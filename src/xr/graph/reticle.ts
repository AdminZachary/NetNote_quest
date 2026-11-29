/**
 * The hologram around the note you are reading: a globe of golden light made of particles and broken,
 * hand-drawn strokes, wrapping the star in three dimensions so it reads as a solid thing from any side.
 *
 *   - meridian and latitude arcs, broken into strokes with gaps and a slight wobble, as if sketched
 *     in light, each traced by a stream of glowing particles over a faint thread;
 *   - rays from a bright core ring out towards the shell;
 *   - sparks scattered over and inside the shell that flicker on and off;
 *   - a soft golden volume, and a small data readout off to the side on a leader line.
 *
 * When you pick a note the globe is drawn on: the strokes light up round it in about half a second.
 * It turns slowly; with "reduce motion" on it stands still and does not flicker.
 *
 * Everything is additive and none of it is pickable. About seven thousand points in one draw.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Group,
  Line,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  Points,
  RingGeometry,
  SRGBColorSpace,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
} from '@iwsdk/core';
import { bubbleOpacity, glowBubble, hudRing, tickRing } from './hud-ring';

export const HUD = '#5ff2ff';
/** the hologram's gold */
export const AMBER = '#ffb347';
export const MONO = '"JetBrains Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

/** A small seeded random generator, so the globe looks the same every time. */
export function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export interface GlobeParts {
  /** particle positions (radius ~1) */
  pos: Float32Array;
  /** per particle: size factor, flicker phase, kind (0 stroke, 1 spark, 2 ray), when it is drawn on (0..1) */
  size: Float32Array;
  phase: Float32Array;
  kind: Float32Array;
  reveal: Float32Array;
  /** thread segments under the strokes (pairs of points) and when each is drawn on */
  lines: Float32Array;
  lineReveal: Float32Array;
}

/**
 * Build the globe: broken meridians and latitudes with a slight wobble, rays out of the core, and
 * sparks. Pure, so it can be tested.
 */
export function buildGlobe(seed = 7): GlobeParts {
  const r = rng(seed);
  const pos: number[] = [];
  const size: number[] = [];
  const phase: number[] = [];
  const kind: number[] = [];
  const reveal: number[] = [];
  const lines: number[] = [];
  const lineReveal: number[] = [];
  const add = (p: Vector3, s: number, k: number, rv: number): void => {
    pos.push(p.x, p.y, p.z);
    size.push(s);
    phase.push(r());
    kind.push(k);
    reveal.push(Math.min(1, Math.max(0, rv)));
  };
  /** follow a curve f(t), t in [a, b], in strokes with gaps, a particle every `step` */
  const strokes = (f: (t: number, out: Vector3) => Vector3, a: number, b: number, step: number, revealOf: (p: Vector3) => number): void => {
    let t = a + r() * 0.2;
    const p = new Vector3();
    while (t < b) {
      const len = 0.15 + r() * 0.6;
      const end = Math.min(b, t + len);
      // a hand-drawn wobble: a slow change of radius along the stroke
      const w0 = (r() - 0.5) * 0.05;
      const w1 = (r() - 0.5) * 0.05;
      let prev: Vector3 | null = null;
      for (let u = t; u <= end; u += step) {
        const k = (u - t) / Math.max(1e-6, end - t);
        f(u, p).multiplyScalar(1 + w0 + (w1 - w0) * k + (r() - 0.5) * 0.012);
        const rv = revealOf(p);
        add(p, 0.55 + r() * 0.9 * (r() < 0.12 ? 2.2 : 1), 0, rv);
        if (prev) {
          lines.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
          lineReveal.push(rv, rv);
        }
        prev = p.clone();
      }
      t = end + 0.04 + r() * 0.3;
    }
  };
  // the draw-on sweeps round the globe, from the front to the back
  const around = (p: Vector3): number => 0.15 + 0.75 * (0.5 - Math.atan2(p.x, p.z) / (2 * Math.PI));
  // meridians: great circles through the poles
  const M = 14;
  for (let i = 0; i < M; i++) {
    const lon = (i / M) * Math.PI + (r() - 0.5) * 0.12;
    const tilt = (r() - 0.5) * 0.1;
    strokes((t, out) => out.set(Math.sin(t) * Math.cos(lon), Math.cos(t) + tilt * Math.sin(t), Math.sin(t) * Math.sin(lon)), 0, Math.PI * 2, 0.022, around);
  }
  // latitudes
  for (const lat of [-62, -42, -21, 0, 21, 42, 62]) {
    const y = Math.sin((lat * Math.PI) / 180);
    const c = Math.cos((lat * Math.PI) / 180);
    strokes((t, out) => out.set(Math.cos(t) * c, y, Math.sin(t) * c), 0, Math.PI * 2, 0.022 / c, around);
  }
  // rays out of the core
  for (let i = 0; i < 30; i++) {
    const d = new Vector3(r() - 0.5, (r() - 0.5) * 0.8, r() - 0.5).normalize();
    const r0 = 0.62 + r() * 0.05;
    const r1 = 0.8 + r() * 0.35;
    let prev: Vector3 | null = null;
    for (let s = r0; s <= r1; s += 0.03) {
      const p = d.clone().multiplyScalar(s);
      const rv = (s - r0) * 0.25;
      add(p, 0.5 + r() * 0.6, 2, rv);
      if (prev) {
        lines.push(prev.x, prev.y, prev.z, p.x, p.y, p.z);
        lineReveal.push(rv, rv);
      }
      prev = p;
    }
  }
  // sparks over and inside the shell
  for (let i = 0; i < 450; i++) {
    const d = new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
    const rr = r() < 0.75 ? 0.9 + r() * 0.25 : 0.55 + r() * 0.35;
    add(d.multiplyScalar(rr), 0.6 + r() * 1.6, 1, 0.3 + r() * 0.7);
  }
  return {
    pos: new Float32Array(pos),
    size: new Float32Array(size),
    phase: new Float32Array(phase),
    kind: new Float32Array(kind),
    reveal: new Float32Array(reveal),
    lines: new Float32Array(lines),
    lineReveal: new Float32Array(lineReveal),
  };
}

const POINT_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;
attribute float aKind;
attribute float aReveal;
uniform float uTime;
uniform float uOpen;
uniform float uSize;
uniform float uHalfH;
uniform float uStill;
varying float vA;
varying float vHot;
void main() {
  // drawn on as the globe opens, each point lighting up with a short flare
  float on = smoothstep(aReveal, aReveal + 0.08, uOpen * 1.15);
  float flare = on * (1.0 - smoothstep(aReveal + 0.08, aReveal + 0.3, uOpen * 1.15));
  float tw;
  if (aKind > 0.5 && aKind < 1.5) {
    // sparks blink on and off
    float s = 0.5 + 0.5 * sin(uTime * (2.0 + aPhase * 5.0) + aPhase * 40.0);
    tw = mix(0.5, pow(s, 6.0) * 1.4, uStill);
  } else {
    // strokes shimmer, with a glint running along them now and then
    tw = 0.32 + uStill * (0.18 * sin(uTime * 4.0 + aPhase * 30.0) + 0.7 * pow(max(0.0, sin(uTime * 0.9 + aPhase * 6.2831)), 24.0));
  }
  vA = on * tw + flare * 1.2;
  vHot = clamp((aSize - 1.2) * 0.8 + flare, 0.0, 1.0);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(uSize * aSize * projectionMatrix[1][1] * uHalfH / max(0.05, -mv.z), 1.0, 14.0);
}`;

const POINT_FRAG = /* glsl */ `
uniform float uOpacity;
varying float vA;
varying float vHot;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.0, d);
  a *= a;
  vec3 gold = vec3(1.0, 0.62, 0.18);
  vec3 hot = vec3(1.0, 0.9, 0.62);
  gl_FragColor = vec4(mix(gold, hot, vHot) * a * vA * uOpacity, 1.0);
}`;

const LINE_VERT = /* glsl */ `
attribute float aReveal;
uniform float uOpen;
varying float vA;
void main() {
  vA = smoothstep(aReveal, aReveal + 0.1, uOpen * 1.15);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const LINE_FRAG = /* glsl */ `
uniform float uOpacity;
varying float vA;
void main() {
  gl_FragColor = vec4(vec3(1.0, 0.6, 0.2) * vA * uOpacity, 1.0);
}`;

export class Reticle {
  readonly group = new Group();
  /** everything that wraps the star (scaled to the star's size, sits on it) */
  private readonly shell = new Group();
  private readonly globe = new Group();
  private readonly points: Points<BufferGeometry, ShaderMaterial>;
  private readonly threads: LineSegments<BufferGeometry, ShaderMaterial>;
  /** the bright rings at the heart, turned towards you */
  private readonly core = new Group();
  private readonly coreRings: Mesh<RingGeometry, ShaderMaterial>[] = [];
  private readonly bubble: Mesh<SphereGeometry, ShaderMaterial>;
  /** pixels in half the view's height (for point sizes); set by whoever draws */
  halfH = 1000;
  private time = 0;
  private readonly readout: Sprite;
  private readonly leader: Line;
  private readonly canvas = document.createElement('canvas');
  private readonly tex: CanvasTexture;
  private target: string | null = null;
  private open = 0;
  private text = '';

  constructor() {
    this.group.name = 'reticle';
    const add = { transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false } as const;
    const parts = buildGlobe();
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(parts.pos, 3));
    g.setAttribute('aSize', new BufferAttribute(parts.size, 1));
    g.setAttribute('aPhase', new BufferAttribute(parts.phase, 1));
    g.setAttribute('aKind', new BufferAttribute(parts.kind, 1));
    g.setAttribute('aReveal', new BufferAttribute(parts.reveal, 1));
    this.points = new Points(
      g,
      new ShaderMaterial({
        vertexShader: POINT_VERT,
        fragmentShader: POINT_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uOpen: { value: 0 },
          uSize: { value: 0.0042 },
          uHalfH: { value: 1000 },
          uStill: { value: 1 },
          uOpacity: { value: 1 },
        },
        ...add,
      }),
    );
    const lg = new BufferGeometry();
    lg.setAttribute('position', new BufferAttribute(parts.lines, 3));
    lg.setAttribute('aReveal', new BufferAttribute(parts.lineReveal, 1));
    this.threads = new LineSegments(
      lg,
      new ShaderMaterial({ vertexShader: LINE_VERT, fragmentShader: LINE_FRAG, uniforms: { uOpen: { value: 0 }, uOpacity: { value: 0.3 } }, ...add }),
    );
    // a slight tilt, as in a hologram hanging in the air
    this.globe.rotation.set(0.32, 0, -0.18);
    this.globe.add(this.points, this.threads);
    this.bubble = glowBubble(AMBER);
    this.bubble.scale.setScalar(0.98);
    // the core: a bright ring with fainter ones round it
    for (const o of [
      { inner: 0.48, outer: 0.52, color: '#ffd27a', sweep: 0.6 },
      { inner: 0.55, outer: 0.58, color: AMBER, arcs: 12, gap: 0.35, sweep: -0.4 },
      { inner: 0.6, outer: 0.62, color: AMBER, ticks: 60, sweep: 0.25 },
    ]) {
      const m = hudRing(o);
      this.core.add(m);
      this.coreRings.push(m);
    }
    this.shell.add(this.bubble, this.globe, this.core);
    this.shell.traverse((o) => {
      o.raycast = () => undefined;
      o.frustumCulled = false;
      o.renderOrder = 4;
    });
    this.canvas.width = 640;
    this.canvas.height = 120;
    this.tex = new CanvasTexture(this.canvas);
    this.tex.colorSpace = SRGBColorSpace;
    this.readout = new Sprite(new SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending }));
    this.readout.center.set(0, 0.5);
    this.readout.raycast = () => undefined;
    this.readout.renderOrder = 6;
    const ldg = new BufferGeometry();
    ldg.setAttribute('position', new BufferAttribute(new Float32Array(6), 3));
    this.leader = new Line(ldg, new LineBasicMaterial({ color: AMBER, transparent: true, opacity: 0.7, depthWrite: false }));
    this.leader.frustumCulled = false;
    this.leader.raycast = () => undefined;
    this.group.add(this.shell, this.readout, this.leader);
    this.group.visible = false;
  }

  /** The readout's lines: a title and one line of numbers. */
  private draw(title: string, data: string): void {
    const key = title + '\u0000' + data;
    if (key === this.text) return;
    this.text = key;
    const g = this.canvas.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, 640, 120);
    g.fillStyle = AMBER;
    g.fillRect(0, 8, 4, 104);
    g.font = `600 40px ${MONO}`;
    g.textBaseline = 'middle';
    g.shadowColor = AMBER;
    g.shadowBlur = 10;
    g.fillText(title.toUpperCase().slice(0, 22), 22, 38);
    g.shadowBlur = 0;
    g.font = `30px ${MONO}`;
    g.fillStyle = 'rgba(255, 214, 150, 0.85)';
    g.fillText(data, 22, 88);
    this.tex.needsUpdate = true;
  }

  /**
   * Per frame. `at` is the star (layout units, in the graph's root), `radius` its drawn radius (layout),
   * `scale` the graph's world scale, `up`/`right` the screen axes in layout space.
   */
  update(
    id: string | null,
    at: Vector3 | null,
    radius: number,
    scale: number,
    up: Vector3,
    right: Vector3,
    info: { title: string; data: string },
    dt: number,
    reduced: boolean,
  ): void {
    if (id !== this.target) {
      this.target = id;
      if (id) this.open = reduced ? 1 : 0;
    }
    const on = !!id && !!at;
    this.open = on ? Math.min(1, this.open + dt / 0.6) : Math.max(0, this.open - dt / 0.25);
    this.group.visible = this.open > 0.001 && !!at;
    if (!this.group.visible || !at) return;
    if (!reduced) this.time = (this.time + dt) % 1000;
    const k = 1 - Math.pow(1 - this.open, 3);
    // the globe: about 3.5 star radii in the world (never tiny), swelling out of the star
    const world = Math.max(radius * scale * 7, 0.07);
    const shellR = (world * 0.32 * (0.6 + 0.4 * k)) / scale;
    this.shell.position.copy(at);
    this.shell.scale.setScalar(shellR);
    const t = this.time;
    this.globe.rotation.y = t * 0.16;
    // the core faces you
    const rx = right.clone().normalize();
    const uy = up.clone().normalize();
    this.core.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(rx, uy, new Vector3().crossVectors(rx, uy)));
    const pu = this.points.material.uniforms;
    pu.uTime!.value = t;
    pu.uOpen!.value = this.open;
    pu.uHalfH!.value = this.halfH;
    // points sized in metres, in step with the globe
    pu.uSize!.value = 0.003 * Math.min(2, Math.max(0.6, world / 0.08));
    pu.uStill!.value = reduced ? 0 : 1;
    pu.uOpacity!.value = Math.min(1, this.open * 2);
    const tu = this.threads.material.uniforms;
    tu.uOpen!.value = this.open;
    tu.uOpacity!.value = 0.22 * Math.min(1, this.open * 2);
    this.coreRings.forEach((m, i) => {
      m.rotation.z = t * (i === 1 ? -0.5 : 0.3);
      tickRing(m, t, (i === 0 ? 1 : 0.6) * k);
    });
    bubbleOpacity(this.bubble, 0.2 * k);
    // the readout: off to the upper right of the globe, on a short leader line
    this.draw(info.title, info.data);
    const R = (world * 0.5) / scale;
    const from = at
      .clone()
      .addScaledVector(right, R * 0.68)
      .addScaledVector(up, R * 0.68);
    const to = from
      .clone()
      .addScaledVector(right, R * 0.35)
      .addScaledVector(up, R * 0.35);
    const lp = this.leader.geometry.getAttribute('position') as BufferAttribute;
    lp.setXYZ(0, from.x, from.y, from.z);
    lp.setXYZ(1, to.x, to.y, to.z);
    lp.needsUpdate = true;
    const h = 0.032 / scale;
    this.readout.scale.set(h * (640 / 120), h, 1);
    this.readout.position.copy(to).addScaledVector(right, 0.006 / scale);
    (this.readout.material as SpriteMaterial).opacity = k;
    (this.leader.material as LineBasicMaterial).opacity = 0.7 * k;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
    this.threads.geometry.dispose();
    this.threads.material.dispose();
    for (const m of this.coreRings) {
      m.geometry.dispose();
      m.material.dispose();
    }
    this.bubble.geometry.dispose();
    this.bubble.material.dispose();
    this.tex.dispose();
    this.readout.material.dispose();
    this.leader.geometry.dispose();
  }
}
