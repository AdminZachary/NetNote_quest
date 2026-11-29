/**
 * The holographic target around the note you are reading: a ring of fine ticks turning slowly, an arc
 * sweeping the other way, a dashed inner circle, and a small data readout off to the side on a leader
 * line (links out, links in, topic). It opens out of the star in about a third of a second when you
 * pick a note, and it stands still when "reduce motion" is on.
 *
 * One billboard quad with the whole ring drawn in its fragment shader (no textures, one draw call),
 * plus a sprite and a two-point line for the readout.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  Line,
  LineBasicMaterial,
  Mesh,
  PlaneGeometry,
  SRGBColorSpace,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  Vector3,
} from '@iwsdk/core';

export const HUD = '#5ff2ff';
export const MONO = '"JetBrains Mono", "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

const VERT = /* glsl */ `
uniform float uSize;
varying vec2 vUv;
void main() {
  vec4 c = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  c.xy += position.xy * uSize;
  vUv = position.xy * 2.0;
  gl_Position = projectionMatrix * c;
}`;

const FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uTime;
uniform float uOpen;
varying vec2 vUv;
const float TAU = 6.2831853;
float band(float r, float a, float b, float aa) { return smoothstep(a - aa, a, r) * (1.0 - smoothstep(b, b + aa, r)); }
void main() {
  float r = length(vUv) / max(0.35, uOpen);
  if (r > 1.0) discard;
  float ang = atan(vUv.y, vUv.x);
  float aa = fwidth(r) * 1.2;
  float a = 0.0;
  // outer hairline circle
  a += band(r, 0.615, 0.625, aa) * 0.55;
  // ticks: 72 of them, every sixth longer, turning slowly
  float t1 = fract((ang + uTime * 0.12) / TAU * 72.0);
  float tick = 1.0 - smoothstep(0.0, 0.18, abs(t1 - 0.5) - 0.32);
  float majorTick = 1.0 - step(1.0 / 12.0, fract((ang + uTime * 0.12) / TAU * 12.0));
  a += tick * band(r, 0.66, mix(0.7, 0.76, majorTick), aa) * 0.8;
  // a sweeping arc the other way, and a short one opposite it
  float s = fract((ang - uTime * 0.45) / TAU);
  a += (step(s, 0.22) + step(0.5, s) * step(s, 0.55)) * band(r, 0.8, 0.83, aa);
  // a dashed inner circle
  float d = fract((ang + uTime * 0.3) / TAU * 28.0);
  a += step(d, 0.55) * band(r, 0.47, 0.485, aa) * 0.6;
  // four little brackets at the compass points
  float q = abs(fract(ang / TAU * 4.0 + 0.5) - 0.5);
  a += step(q, 0.035) * band(r, 0.9, 0.97, aa);
  a *= smoothstep(0.0, 0.6, uOpen);
  gl_FragColor = vec4(uColor * a, 1.0);
}`;

export class Reticle {
  readonly group = new Group();
  private readonly ring: Mesh;
  private readonly mat: ShaderMaterial;
  private readonly readout: Sprite;
  private readonly leader: Line;
  private readonly canvas = document.createElement('canvas');
  private readonly tex: CanvasTexture;
  private target: string | null = null;
  private open = 0;
  private text = '';

  constructor() {
    this.group.name = 'reticle';
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uColor: { value: new Color(HUD) }, uTime: { value: 0 }, uOpen: { value: 0 }, uSize: { value: 0.1 } },
    });
    this.ring = new Mesh(new PlaneGeometry(1, 1), this.mat);
    this.ring.frustumCulled = false;
    this.ring.raycast = () => undefined;
    this.ring.renderOrder = 4;
    this.canvas.width = 640;
    this.canvas.height = 120;
    this.tex = new CanvasTexture(this.canvas);
    this.tex.colorSpace = SRGBColorSpace;
    this.readout = new Sprite(new SpriteMaterial({ map: this.tex, transparent: true, depthWrite: false, depthTest: false, blending: AdditiveBlending }));
    this.readout.center.set(0, 0.5);
    this.readout.raycast = () => undefined;
    this.readout.renderOrder = 6;
    const lg = new BufferGeometry();
    lg.setAttribute('position', new BufferAttribute(new Float32Array(6), 3));
    this.leader = new Line(lg, new LineBasicMaterial({ color: HUD, transparent: true, opacity: 0.7, depthWrite: false }));
    this.leader.frustumCulled = false;
    this.leader.raycast = () => undefined;
    this.group.add(this.ring, this.readout, this.leader);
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
    g.fillStyle = HUD;
    g.fillRect(0, 8, 4, 104);
    g.font = `600 40px ${MONO}`;
    g.textBaseline = 'middle';
    g.shadowColor = HUD;
    g.shadowBlur = 10;
    g.fillText(title.toUpperCase().slice(0, 22), 22, 38);
    g.shadowBlur = 0;
    g.font = `30px ${MONO}`;
    g.fillStyle = 'rgba(160, 245, 255, 0.85)';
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
    this.open = on ? Math.min(1, this.open + dt / 0.35) : Math.max(0, this.open - dt / 0.2);
    this.group.visible = this.open > 0.001 && !!at;
    if (!this.group.visible || !at) return;
    if (!reduced) this.mat.uniforms.uTime!.value = (this.mat.uniforms.uTime!.value + dt) % 1000;
    const k = 1 - Math.pow(1 - this.open, 3);
    this.mat.uniforms.uOpen!.value = k;
    // the ring: a fixed size around the star in the world (about 7 star radii, never tiny)
    const world = Math.max(radius * scale * 7, 0.06);
    this.mat.uniforms.uSize!.value = world;
    this.ring.position.copy(at);
    // the readout: off to the upper right of the ring, on a short leader line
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
    this.ring.geometry.dispose();
    this.mat.dispose();
    this.tex.dispose();
    this.readout.material.dispose();
    this.leader.geometry.dispose();
  }
}
