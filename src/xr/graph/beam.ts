/**
 * Lumen's light itself: a soft cone of gold from the finger ring, with no hard edge (it is brightest
 * along its middle and fades out towards its sides and its far end), a few specks of light drifting
 * along it to give it depth, and, while the ring is being made, motes gathering onto the ring to show
 * the gesture was understood. Cheap on Quest: one open cone (32 sides, 2 rings of vertices), about a
 * hundred points; additive, no depth writes, nothing drawn while it is off.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  Points,
  PointsMaterial,
  ShaderMaterial,
  Vector3,
} from '@iwsdk/core';
import { dotTexture } from '../motion/materialize';
import { LUMEN } from './hidden-links';

/** how far the light reaches, metres (the graph is within a few metres of you) */
export const BEAM_LENGTH = 4;
const SPECKS = 90;
const MOTES = 28;

const CONE_VERT = /* glsl */ `
varying float vAlong;
varying float vFacing;
void main() {
  // the cone is built along +y from its tip (y = 0) to its base (y = 1)
  vAlong = position.y;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * normal);
  vec3 v = normalize(cameraPosition - w.xyz);
  // seen face on (the middle of the cone) it is bright; at its silhouette it fades to nothing
  vFacing = abs(dot(n, v));
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const CONE_FRAG = /* glsl */ `
uniform vec3 uBody;
uniform vec3 uCore;
uniform vec3 uHaze;
uniform float uOn;
uniform float uFound;
varying float vAlong;
varying float vFacing;
void main() {
  float soft = vFacing * vFacing;
  float core = pow(vFacing, 6.0);
  // it grows from the ring and thins out into the room
  float along = smoothstep(0.0, 0.03, vAlong) * exp(-vAlong * 1.8);
  vec3 c = mix(uHaze, uBody, soft) + uCore * core * 0.8;
  float a = (0.13 * soft + 0.16 * core) * along * uOn * (1.0 + 0.5 * uFound);
  if (a < 0.002) discard;
  gl_FragColor = vec4(c, a);
}`;

export class LumenBeam {
  readonly group = new Group();
  private readonly cone: Mesh;
  private readonly coneMat: ShaderMaterial;
  private readonly specks: Points;
  private readonly motes: Points;
  /** per speck: how far along (0–1), angle round the axis, how far out (0–1), speed */
  private readonly speck = Array.from({ length: SPECKS }, () => ({
    t: Math.random(),
    a: Math.random() * Math.PI * 2,
    r: Math.sqrt(Math.random()),
    v: 0.05 + Math.random() * 0.1,
  }));
  private readonly moteA = Array.from({ length: MOTES }, (_, i) => (i / MOTES) * Math.PI * 2 + Math.random() * 0.3);
  private readonly tmp = new Vector3();
  private readonly u = new Vector3();
  private readonly w = new Vector3();
  private spin = 0;

  constructor() {
    this.group.name = 'lumen-beam';
    // an open cone, tip at the origin, opening along +y to a radius of 1 at y = 1 (scaled to the angle)
    const g = new CylinderGeometry(1, 0, 1, 32, 1, true);
    g.translate(0, 0.5, 0);
    this.coneMat = new ShaderMaterial({
      vertexShader: CONE_VERT,
      fragmentShader: CONE_FRAG,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
      blending: AdditiveBlending,
      uniforms: {
        uBody: { value: new Color(LUMEN.body) },
        uCore: { value: new Color(LUMEN.core) },
        uHaze: { value: new Color(LUMEN.haze) },
        uOn: { value: 0 },
        uFound: { value: 0 },
      },
    });
    this.cone = new Mesh(g, this.coneMat);
    this.specks = this.points(SPECKS, LUMEN.speck, 0.009);
    this.motes = this.points(MOTES, LUMEN.core, 0.005);
    for (const o of [this.cone, this.specks, this.motes]) {
      o.frustumCulled = false;
      o.raycast = () => {};
      o.renderOrder = 7;
      this.group.add(o);
    }
    this.group.visible = false;
  }

  private points(n: number, color: string, size: number): Points {
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(n * 3), 3));
    const mat = new PointsMaterial({
      color: new Color(color),
      map: dotTexture(),
      size,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    return new Points(geo, mat);
  }

  /** Is anything drawn? */
  get shown(): boolean {
    return this.group.visible;
  }

  /**
   * Per frame. `from`/`dir`/`half` is the light (null while off); `on` fades it (0–1); `found`
   * brightens it while it falls on a hidden pair; `charge` (0–1) gathers motes onto the ring
   * (`ring` centre, radius, facing `eye`) before the light comes on.
   */
  update(
    beam: { from: Vector3; dir: Vector3; half: number } | null,
    on: number,
    found: number,
    ring: { centre: Vector3; radius: number } | null,
    charge: number,
    eye: Vector3,
    dt: number,
    reduced: boolean,
  ): void {
    const gathering = ring && charge > 0 && on < 0.99 ? charge * (1 - on) : 0;
    this.group.visible = (on > 0.002 && !!beam) || gathering > 0.002;
    if (!this.group.visible) return;
    this.spin += reduced ? 0 : dt;
    // the cone
    this.cone.visible = !!beam && on > 0.002;
    if (beam && this.cone.visible) {
      const len = BEAM_LENGTH;
      const r = Math.tan(beam.half) * len;
      this.cone.position.copy(beam.from);
      this.cone.quaternion.setFromUnitVectors(this.tmp.set(0, 1, 0), beam.dir);
      this.cone.scale.set(r, len, r);
      this.coneMat.uniforms.uOn!.value = on;
      this.coneMat.uniforms.uFound!.value = found;
    }
    // specks drifting out along it, thinning with distance
    const sp = this.specks.geometry.getAttribute('position') as BufferAttribute;
    (this.specks.material as PointsMaterial).opacity = beam ? 0.85 * on : 0;
    if (beam) {
      this.basis(beam.dir);
      const len = BEAM_LENGTH * 0.6;
      const tan = Math.tan(beam.half) * 0.9;
      this.speck.forEach((s, i) => {
        if (!reduced) {
          s.t += s.v * dt;
          if (s.t > 1) {
            s.t = 0;
            s.a = Math.random() * Math.PI * 2;
            s.r = Math.sqrt(Math.random());
          }
        }
        // more of them near the ring (t squared), where the light is strongest
        const d = s.t * s.t * len;
        const rr = s.r * tan * d;
        this.tmp
          .copy(beam.from)
          .addScaledVector(beam.dir, d)
          .addScaledVector(this.u, Math.cos(s.a + this.spin * 0.2) * rr)
          .addScaledVector(this.w, Math.sin(s.a + this.spin * 0.2) * rr);
        sp.setXYZ(i, this.tmp.x, this.tmp.y, this.tmp.z);
      });
      sp.needsUpdate = true;
    }
    // motes closing in on the ring while it is being made
    const mp = this.motes.geometry.getAttribute('position') as BufferAttribute;
    (this.motes.material as PointsMaterial).opacity = 0.9 * gathering;
    if (ring && gathering > 0) {
      this.basis(this.tmp.copy(eye).sub(ring.centre).normalize());
      const k = 1 - charge;
      this.moteA.forEach((a0, i) => {
        const a = a0 + this.spin * (1.2 + 2.5 * k);
        const rr = ring.radius * (1 + 2.6 * k * k) + 0.004;
        const p = this.tmp
          .copy(ring.centre)
          .addScaledVector(this.u, Math.cos(a) * rr)
          .addScaledVector(this.w, Math.sin(a) * rr);
        mp.setXYZ(i, p.x, p.y, p.z);
      });
      mp.needsUpdate = true;
    }
  }

  /** two unit vectors square to `axis` (and to each other), into `u` and `w` */
  private basis(axis: Vector3): void {
    const a = axis.clone();
    this.u.set(0, 1, 0);
    if (Math.abs(a.dot(this.u)) > 0.9) this.u.set(1, 0, 0);
    this.u.cross(a).normalize();
    this.w.copy(a).cross(this.u).normalize();
  }

  dispose(): void {
    for (const o of [this.cone, this.specks, this.motes]) {
      o.geometry.dispose();
      (o.material as ShaderMaterial | PointsMaterial).dispose();
    }
  }
}
