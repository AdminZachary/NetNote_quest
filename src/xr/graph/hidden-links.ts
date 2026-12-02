/**
 * What Lumen's light shows: golden dashed threads between notes that probably belong together but
 * are not linked yet, with a soft glow on the stars at their ends. They are always there, but drawn
 * only inside the cone of light (a mask in the shader, with a soft edge), so outside it the graph
 * looks exactly as before. The pair you held the light on stays a moment after the light moves on,
 * fading slowly.
 *
 * Cheap on Quest: one ribbon (4 vertices) per pair and one quad per end, at most MAX_PAIRS pairs,
 * additive and without depth writes; nothing is drawn at all while the lens is down.
 */
import { AdditiveBlending, BufferAttribute, DoubleSide, BufferGeometry, Color, Group, Mesh, ShaderMaterial, type Vector3 } from '@iwsdk/core';

/** Lumen's golds: the light, its bright core, the haze round it, and the specks that drift in it */
export const LUMEN = { body: '#FFD166', core: '#FFE8B0', haze: '#D9A441', speck: '#FFF5DE' } as const;

export const MAX_PAIRS = 40;

const MASK = /* glsl */ `
uniform vec3 uEye;
uniform vec3 uDir;
uniform float uCosOuter;
uniform float uCosInner;
uniform float uOn;
uniform float uKeep;
uniform float uKeepA;
float lensMask(vec3 w) {
  float c = dot(normalize(w - uEye), uDir);
  return smoothstep(uCosOuter, uCosInner, c) * uOn;
}`;

const RIBBON_VERT = /* glsl */ `
attribute vec3 aOther;
attribute float aSide;
attribute float aT;
attribute float aPair;
uniform float uWidth;
uniform float uFocus;
varying vec3 vWorld;
varying float vSide;
varying float vDist;
varying float vFocus;
varying float vKeep;
uniform float uKeep;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec3 o = (modelMatrix * vec4(aOther, 1.0)).xyz;
  float len = distance(w.xyz, o);
  // always from a to b, so both ends offset to the same side
  vec3 dir = (aT < 0.5 ? 1.0 : -1.0) * (o - w.xyz) / max(len, 1e-5);
  vec3 toCam = cameraPosition - w.xyz;
  vec3 side = normalize(cross(dir, normalize(toCam)));
  float focus = abs(aPair - uFocus) < 0.5 ? 1.0 : 0.0;
  // the width is an angle (so the thread looks equally fine near and far)
  w.xyz += side * aSide * uWidth * length(toCam) * (1.0 + 0.7 * focus);
  vWorld = w.xyz;
  vSide = aSide;
  vDist = aT * len;
  vFocus = focus;
  vKeep = abs(aPair - uKeep) < 0.5 ? 1.0 : 0.0;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const RIBBON_FRAG = /* glsl */ `
${MASK}
uniform vec3 uColor;
uniform float uDash;
uniform float uTime;
varying vec3 vWorld;
varying float vSide;
varying float vDist;
varying float vFocus;
varying float vKeep;
void main() {
  float m = max(lensMask(vWorld), vKeep * uKeepA);
  if (m <= 0.001) discard;
  // soft dashes that drift slowly from one note to the other
  float f = fract(vDist / uDash - uTime);
  float dash = smoothstep(0.0, 0.12, f) * (1.0 - smoothstep(0.5, 0.62, f));
  float across = 1.0 - vSide * vSide;
  float a = m * across * mix(0.25, 1.0, dash) * (0.7 + 0.5 * vFocus);
  gl_FragColor = vec4(uColor * (1.0 + 0.7 * vFocus), a);
}`;

const GLOW_VERT = /* glsl */ `
attribute vec2 aCorner;
attribute float aPair;
uniform float uSize;
uniform float uFocus;
varying vec3 vWorld;
varying vec2 vUv;
varying float vFocus;
varying float vKeep;
uniform float uKeep;
void main() {
  vec3 c = (modelMatrix * vec4(position, 1.0)).xyz;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float focus = abs(aPair - uFocus) < 0.5 ? 1.0 : 0.0;
  float s = uSize * distance(cameraPosition, c) * (1.0 + 0.8 * focus);
  // in front of the star, not inside it (the star would hide half of it)
  c += normalize(cameraPosition - c) * s;
  vWorld = c;
  vUv = aCorner;
  vFocus = focus;
  vKeep = abs(aPair - uKeep) < 0.5 ? 1.0 : 0.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(c + (right * aCorner.x + up * aCorner.y) * s, 1.0);
}`;

const GLOW_FRAG = /* glsl */ `
${MASK}
uniform vec3 uColor;
varying vec3 vWorld;
varying vec2 vUv;
varying float vFocus;
varying float vKeep;
void main() {
  float m = max(lensMask(vWorld), vKeep * uKeepA);
  float r = length(vUv);
  if (m <= 0.001 || r > 1.0) discard;
  float g = exp(-r * r * 5.0) + 0.5 * exp(-pow((r - 0.62) / 0.08, 2.0)) * vFocus;
  gl_FragColor = vec4(uColor, g * m * (0.55 + 0.45 * vFocus));
}`;

export class HiddenLinks {
  readonly group = new Group();
  private ribbon: Mesh | null = null;
  private glow: Mesh | null = null;
  private pairs: [number, number][] = [];
  private readonly uniforms = {
    uEye: { value: [0, 0, 0] as number[] },
    uDir: { value: [0, 0, -1] as number[] },
    uCosOuter: { value: 1 },
    uCosInner: { value: 1 },
    uOn: { value: 0 },
    uFocus: { value: -1 },
    uKeep: { value: -1 },
    uKeepA: { value: 0 },
    uColor: { value: new Color(LUMEN.body) },
    uWidth: { value: 0.0019 }, // half width, radians
    uDash: { value: 0.016 },
    uSize: { value: 0.009 }, // radians
    uTime: { value: 0 },
  };
  private readonly ribbonMat: ShaderMaterial;
  private readonly glowMat: ShaderMaterial;

  constructor() {
    this.group.name = 'hidden-links';
    this.group.visible = false;
    const common = { uniforms: this.uniforms, transparent: true, depthWrite: false, blending: AdditiveBlending };
    // the ribbon turns to face you, so whichever way round it is wound, it must not be culled
    this.ribbonMat = new ShaderMaterial({ ...common, side: DoubleSide, vertexShader: RIBBON_VERT, fragmentShader: RIBBON_FRAG });
    this.glowMat = new ShaderMaterial({ ...common, vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG });
  }

  get count(): number {
    return this.pairs.length;
  }

  /** The pairs to draw, as indices into the graph's positions (layout units). */
  set(pairs: [number, number][]): void {
    this.pairs = pairs.slice(0, MAX_PAIRS);
    for (const m of [this.ribbon, this.glow]) {
      if (!m) continue;
      m.removeFromParent();
      m.geometry.dispose();
    }
    this.ribbon = this.glow = null;
    const n = this.pairs.length;
    if (!n) return;
    // ribbons: 4 vertices per pair (a-, a+, b-, b+)
    const rg = new BufferGeometry();
    rg.setAttribute('position', new BufferAttribute(new Float32Array(n * 12), 3));
    rg.setAttribute('aOther', new BufferAttribute(new Float32Array(n * 12), 3));
    const side = new Float32Array(n * 4);
    const tt = new Float32Array(n * 4);
    const pr = new Float32Array(n * 4);
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      side.set([-1, 1, -1, 1], i * 4);
      tt.set([0, 0, 1, 1], i * 4);
      pr.fill(i, i * 4, i * 4 + 4);
      const o = i * 4;
      idx.push(o, o + 2, o + 1, o + 1, o + 2, o + 3);
    }
    rg.setAttribute('aSide', new BufferAttribute(side, 1));
    rg.setAttribute('aT', new BufferAttribute(tt, 1));
    rg.setAttribute('aPair', new BufferAttribute(pr, 1));
    rg.setIndex(idx);
    this.ribbon = new Mesh(rg, this.ribbonMat);
    // glows: a quad at each end
    const gg = new BufferGeometry();
    gg.setAttribute('position', new BufferAttribute(new Float32Array(n * 2 * 12), 3));
    const corner = new Float32Array(n * 2 * 8);
    const gp = new Float32Array(n * 2 * 4);
    const gi: number[] = [];
    for (let q = 0; q < n * 2; q++) {
      corner.set([-1, -1, 1, -1, 1, 1, -1, 1], q * 8);
      gp.fill(Math.floor(q / 2), q * 4, q * 4 + 4);
      const o = q * 4;
      gi.push(o, o + 1, o + 2, o, o + 2, o + 3);
    }
    gg.setAttribute('aCorner', new BufferAttribute(corner, 2));
    gg.setAttribute('aPair', new BufferAttribute(gp, 1));
    gg.setIndex(gi);
    this.glow = new Mesh(gg, this.glowMat);
    for (const m of [this.ribbon, this.glow]) {
      m.frustumCulled = false;
      m.raycast = () => {};
      m.renderOrder = 6;
      this.group.add(m);
    }
  }

  /**
   * Per frame while the lens is (or is fading) up. `positions` are the graph's, in layout units;
   * eye and dir are in world space; `on` fades the whole thing in and out; `focus` is the pair index
   * the light falls on most squarely (-1 for none); `keep` is a pair that stays shown at `keepA`
   * (0–1) after the light has moved on.
   */
  update(
    positions: readonly Vector3[],
    eye: Vector3,
    dir: Vector3,
    cosOuter: number,
    cosInner: number,
    on: number,
    focus: number,
    dt: number,
    reduced: boolean,
    keep = -1,
    keepA = 0,
  ): void {
    this.group.visible = (on > 0.001 || (keep >= 0 && keepA > 0.001)) && this.pairs.length > 0;
    const u = this.uniforms;
    u.uOn.value = on;
    u.uKeep.value = keep;
    u.uKeepA.value = keepA;
    if (!this.group.visible || !this.ribbon || !this.glow) return;
    u.uEye.value = [eye.x, eye.y, eye.z];
    u.uDir.value = [dir.x, dir.y, dir.z];
    u.uCosOuter.value = cosOuter;
    u.uCosInner.value = cosInner;
    u.uFocus.value = focus;
    if (!reduced) u.uTime.value = (u.uTime.value + dt * 0.6) % 1000;
    const rp = this.ribbon.geometry.getAttribute('position') as BufferAttribute;
    const ro = this.ribbon.geometry.getAttribute('aOther') as BufferAttribute;
    const gp = this.glow.geometry.getAttribute('position') as BufferAttribute;
    this.pairs.forEach(([ia, ib], i) => {
      const a = positions[ia];
      const b = positions[ib];
      if (!a || !b) return;
      for (let k = 0; k < 4; k++) {
        const [p, o] = k < 2 ? [a, b] : [b, a];
        rp.setXYZ(i * 4 + k, p.x, p.y, p.z);
        ro.setXYZ(i * 4 + k, o.x, o.y, o.z);
        gp.setXYZ(i * 8 + k, a.x, a.y, a.z);
        gp.setXYZ(i * 8 + 4 + k, b.x, b.y, b.z);
      }
    });
    rp.needsUpdate = ro.needsUpdate = gp.needsUpdate = true;
  }

  dispose(): void {
    this.set([]);
    this.ribbonMat.dispose();
    this.glowMat.dispose();
  }
}

const RIM_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv * 2.0 - 1.0;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const RIM_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uOn;
uniform float uFound;
varying vec2 vUv;
void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  // a fine golden rim just inside your fingers, a faint warm haze inside it; brighter once it finds something
  float rim = exp(-pow((r - 0.74) / 0.05, 2.0)) * (0.35 + 0.35 * uFound);
  float halo = exp(-pow((r - 0.74) / 0.16, 2.0)) * 0.12;
  float inside = (1.0 - smoothstep(0.66, 0.74, r)) * (0.03 + 0.03 * uFound);
  gl_FragColor = vec4(uColor, (rim + halo + inside) * uOn);
}`;

/** The thin glowing rim at your fingers that tells you the light is on. Faces your eye. */
export class LensRim {
  readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;

  constructor() {
    this.mat = new ShaderMaterial({
      vertexShader: RIM_VERT,
      fragmentShader: RIM_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: AdditiveBlending,
      uniforms: { uColor: { value: new Color(LUMEN.body) }, uOn: { value: 0 }, uFound: { value: 0 } },
    });
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.mesh = new Mesh(g, this.mat);
    this.mesh.name = 'lens-rim';
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
    this.mesh.renderOrder = 30;
  }

  /** Put the rim on the ring (centre, hole radius), facing the eye. */
  place(centre: Vector3, radius: number, eye: Vector3, on: number, found: number): void {
    this.mesh.visible = on > 0.001;
    this.mat.uniforms.uOn!.value = on;
    this.mat.uniforms.uFound!.value = found;
    if (!this.mesh.visible) return;
    this.mesh.position.copy(centre);
    this.mesh.scale.setScalar((radius / 0.74) * 2);
    this.mesh.lookAt(eye);
  }
}
