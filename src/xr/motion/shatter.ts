/**
 * A panel flicked away breaks into light: its own picture (sampled from the panel's canvas, so the
 * text and buttons are what scatters) turns into a cloud of glowing points that blows away in the
 * direction of the flick, spreading out from where it was hit, with a few bright streaks among them.
 * About a second long, then nothing is left. Given a home (a thrown note's star), the points fly out
 * along the throw, hang a moment, then each curves back into the star, taking on its colour.
 * Skipped when "reduce motion" is on (the panel just goes).
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  LineBasicMaterial,
  LineSegments,
  Points,
  PointsMaterial,
  Vector3,
  type Mesh,
} from '@iwsdk/core';
import { dotTexture } from './materialize';

export const SHATTER_SECONDS = 1.05;
/** with a home: seconds out along the throw, the most a point waits to turn back, and its trip home */
const OUT_S = 0.8;
const TURN_S = 0.3;
const HOME_S = 1.0;
export const HOMING_SECONDS = OUT_S + TURN_S + HOME_S;
const ease = (x: number): number => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const MAX_POINTS = 2200;
const STREAKS = 70;
const HUD = new Color('#5ff2ff');

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

interface Burst {
  points: Points;
  streaks: LineSegments;
  p0: Float32Array;
  vel: Float32Array;
  delay: Float32Array;
  streakOf: Uint16Array;
  born: number;
  home: { at: Vector3; color: Color; c0: Float32Array; turn: Float32Array } | null;
}

/**
 * Where a point is `t` seconds after it starts to move: launched at `v`, slowed by air (it never goes
 * much further than about v / DRAG), with a slight lift.
 */
export function driftAt(p0: Vector3, v: Vector3, t: number, out: Vector3): Vector3 {
  const DRAG = 2.6;
  const k = (1 - Math.exp(-DRAG * t)) / DRAG;
  return out
    .copy(p0)
    .addScaledVector(v, k)
    .setY(out.y + 0.04 * t * t);
}

/** Colours to scatter: the panel's picture, small; where it is empty, faint panel glass. */
function samplePicture(canvas: HTMLCanvasElement | null, cols: number, rows: number): Float32Array | null {
  if (!canvas || typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = cols;
  c.height = rows;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  try {
    g.drawImage(canvas, 0, 0, cols, rows);
    const px = g.getImageData(0, 0, cols, rows).data;
    const out = new Float32Array(cols * rows * 4);
    for (let i = 0; i < cols * rows; i++) {
      out[i * 4] = px[i * 4]! / 255;
      out[i * 4 + 1] = px[i * 4 + 1]! / 255;
      out[i * 4 + 2] = px[i * 4 + 2]! / 255;
      out[i * 4 + 3] = px[i * 4 + 3]! / 255;
    }
    return out;
  } catch {
    return null;
  }
}

export class Shatter {
  static now = (): number => performance.now();
  readonly group = new Group();
  private bursts: Burst[] = [];
  private tmp = new Vector3();
  private tmp2 = new Vector3();

  constructor() {
    this.group.name = 'shatter';
  }

  get busy(): boolean {
    return this.bursts.length > 0;
  }

  /**
   * Break `panel` (a plane `widthM` × `heightM`, its picture on `canvas`) into light, blown along `dir`
   * from `hit` (a point on or near the panel; its centre when null). With `home`, the points then
   * fly back into it and take on `homeColor`.
   */
  burst(
    panel: Mesh,
    widthM: number,
    heightM: number,
    canvas: HTMLCanvasElement | null,
    dir: Vector3,
    hit: Vector3 | null = null,
    home: Vector3 | null = null,
    homeColor = '#5ff2ff',
  ): void {
    panel.updateWorldMatrix(true, false);
    const cols = 64;
    const rows = Math.max(8, Math.round((cols * heightM) / widthM));
    const pic = samplePicture(canvas, cols, rows);
    const centre = new Vector3().setFromMatrixPosition(panel.matrixWorld);
    const from = hit ?? centre;
    // a thrown panel (one going home) is flung much further than a flicked one
    const push = dir
      .clone()
      .normalize()
      .multiplyScalar(home ? 2.6 : 1);
    const p0: number[] = [];
    const col: number[] = [];
    const p = new Vector3();
    // every lit pixel of the picture becomes a point; dark glass only now and then
    for (let y = 0; y < rows && p0.length / 3 < MAX_POINTS; y++)
      for (let x = 0; x < cols && p0.length / 3 < MAX_POINTS; x++) {
        const i = (y * cols + x) * 4;
        let r = 0.2,
          g = 0.55,
          b = 0.65,
          a = 0.35;
        if (pic) {
          r = pic[i]!;
          g = pic[i + 1]!;
          b = pic[i + 2]!;
          a = pic[i + 3]!;
        }
        const lum = (0.3 * r + 0.6 * g + 0.1 * b) * a;
        const edge = x === 0 || y === 0 || x === cols - 1 || y === rows - 1;
        if (!edge && lum < 0.18 && Math.random() > 0.22) continue;
        const u = (x + Math.random()) / cols - 0.5;
        const v = 0.5 - (y + Math.random()) / rows;
        p.set(u * widthM, v * heightM, 0).applyMatrix4(panel.matrixWorld);
        p0.push(p.x, p.y, p.z);
        // glass and dim parts glow in the panel cyan; bright parts keep their own colour
        const m = edge || lum < 0.18 ? 0.75 : 1.25;
        const c = edge || lum < 0.18 ? HUD : new Color(r, g, b);
        col.push(c.r * m, c.g * m, c.b * m);
      }
    const n = p0.length / 3;
    const vel = new Float32Array(n * 3);
    const delay = new Float32Array(n);
    const out = new Vector3();
    const span = Math.max(widthM, heightM);
    for (let i = 0; i < n; i++) {
      p.set(p0[i * 3]!, p0[i * 3 + 1]!, p0[i * 3 + 2]!);
      out.copy(p).sub(from);
      const r = out.length();
      // spreading out from the hit, blown along the flick, and a little at random
      out.normalize();
      const v = push
        .clone()
        .multiplyScalar(0.7 + Math.random() * 1.9)
        .addScaledVector(out, 0.35 + Math.random() * 0.75)
        .add(this.tmp.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(0.5));
      vel.set([v.x, v.y, v.z], i * 3);
      // the part that was hit goes first, the far side a moment later
      delay[i] = 0.16 * clamp01(r / span) + Math.random() * 0.04;
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(p0), 3));
    geo.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
    const mat = new PointsMaterial({
      size: 0.0075,
      map: dotTexture(),
      vertexColors: true,
      sizeAttenuation: true,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    const points = new Points(geo, mat);
    points.frustumCulled = false;
    points.raycast = () => {};
    points.renderOrder = 30;
    // a few streaks among them: short bright lines along their own motion
    const streakOf = new Uint16Array(Math.min(STREAKS, n));
    for (let s = 0; s < streakOf.length; s++) streakOf[s] = Math.floor(Math.random() * n);
    const sg = new BufferGeometry();
    sg.setAttribute('position', new BufferAttribute(new Float32Array(streakOf.length * 6), 3));
    const streaks = new LineSegments(sg, new LineBasicMaterial({ color: HUD, transparent: true, opacity: 0.9, depthWrite: false, blending: AdditiveBlending }));
    streaks.frustumCulled = false;
    streaks.raycast = () => {};
    streaks.renderOrder = 30;
    this.group.add(points, streaks);
    const back = home
      ? { at: home.clone(), color: new Color(homeColor), c0: new Float32Array(col), turn: Float32Array.from({ length: n }, () => Math.random() * TURN_S) }
      : null;
    this.bursts.push({ points, streaks, p0: new Float32Array(p0), vel, delay, streakOf, born: Shatter.now(), home: back });
    this.update();
  }

  update(): void {
    const now = Shatter.now();
    for (const b of [...this.bursts]) {
      const t = (now - b.born) / 1000;
      if (t >= (b.home ? HOMING_SECONDS : SHATTER_SECONDS)) {
        this.bursts.splice(this.bursts.indexOf(b), 1);
        for (const o of [b.points, b.streaks]) {
          o.removeFromParent();
          o.geometry.dispose();
          (o.material as PointsMaterial | LineBasicMaterial).dispose();
        }
        continue;
      }
      if (b.home) {
        this.updateHoming(b, t);
        continue;
      }
      const pos = b.points.geometry.getAttribute('position') as BufferAttribute;
      const n = b.delay.length;
      for (let i = 0; i < n; i++) {
        const ti = Math.max(0, t - b.delay[i]!);
        this.tmp.set(b.p0[i * 3]!, b.p0[i * 3 + 1]!, b.p0[i * 3 + 2]!);
        this.tmp2.set(b.vel[i * 3]!, b.vel[i * 3 + 1]!, b.vel[i * 3 + 2]!);
        driftAt(this.tmp, this.tmp2, ti, this.tmp);
        pos.setXYZ(i, this.tmp.x, this.tmp.y, this.tmp.z);
      }
      pos.needsUpdate = true;
      const sp = b.streaks.geometry.getAttribute('position') as BufferAttribute;
      b.streakOf.forEach((i, s) => {
        const ti = Math.max(0, t - b.delay[i]!);
        this.tmp.set(b.p0[i * 3]!, b.p0[i * 3 + 1]!, b.p0[i * 3 + 2]!);
        this.tmp2.set(b.vel[i * 3]!, b.vel[i * 3 + 1]!, b.vel[i * 3 + 2]!);
        const head = driftAt(this.tmp, this.tmp2, ti, new Vector3());
        const tail = driftAt(this.tmp, this.tmp2, Math.max(0, ti - 0.05), new Vector3());
        sp.setXYZ(s * 2, head.x, head.y, head.z);
        sp.setXYZ(s * 2 + 1, tail.x, tail.y, tail.z);
      });
      sp.needsUpdate = true;
      const k = t / SHATTER_SECONDS;
      const pm = b.points.material as PointsMaterial;
      pm.opacity = 1 - k * k;
      pm.size = 0.0075 * (1 - 0.6 * k);
      (b.streaks.material as LineBasicMaterial).opacity = 0.9 * clamp01(1 - k * 1.6);
    }
  }

  /** Out along the throw, then each point arcs back into the star, turning its colour; it fades as it lands. */
  private updateHoming(b: Burst, t: number): void {
    const h = b.home!;
    const pos = b.points.geometry.getAttribute('position') as BufferAttribute;
    const colA = b.points.geometry.getAttribute('color') as BufferAttribute;
    const n = b.delay.length;
    const start = new Vector3();
    let landed = 0;
    for (let i = 0; i < n; i++) {
      this.tmp.set(b.p0[i * 3]!, b.p0[i * 3 + 1]!, b.p0[i * 3 + 2]!);
      this.tmp2.set(b.vel[i * 3]!, b.vel[i * 3 + 1]!, b.vel[i * 3 + 2]!);
      const back = t - OUT_S - h.turn[i]!;
      if (back <= 0) {
        driftAt(this.tmp, this.tmp2, Math.max(0, t - b.delay[i]!), this.tmp);
        pos.setXYZ(i, this.tmp.x, this.tmp.y, this.tmp.z);
        continue;
      }
      driftAt(this.tmp, this.tmp2, Math.max(0, OUT_S + h.turn[i]! - b.delay[i]!), start);
      const e = ease(clamp01(back / HOME_S));
      if (e >= 1) landed++;
      // an arc, bowed up and out a little, so the cloud reads as a stream and not a straight pull
      const d = start.distanceTo(h.at);
      this.tmp.copy(start).lerp(h.at, e);
      this.tmp.y += Math.sin(Math.PI * e) * 0.12 * d;
      pos.setXYZ(i, this.tmp.x, this.tmp.y, this.tmp.z);
      const m = 1 + 0.4 * Math.sin(Math.PI * e);
      colA.setXYZ(
        i,
        (h.c0[i * 3]! * (1 - e) + h.color.r * e) * m,
        (h.c0[i * 3 + 1]! * (1 - e) + h.color.g * e) * m,
        (h.c0[i * 3 + 2]! * (1 - e) + h.color.b * e) * m,
      );
    }
    pos.needsUpdate = true;
    colA.needsUpdate = true;
    const sp = b.streaks.geometry.getAttribute('position') as BufferAttribute;
    b.streakOf.forEach((i, s) => {
      this.tmp.set(b.p0[i * 3]!, b.p0[i * 3 + 1]!, b.p0[i * 3 + 2]!);
      this.tmp2.set(b.vel[i * 3]!, b.vel[i * 3 + 1]!, b.vel[i * 3 + 2]!);
      const ti = Math.min(OUT_S, Math.max(0, t - b.delay[i]!));
      const head = driftAt(this.tmp, this.tmp2, ti, new Vector3());
      const tail = driftAt(this.tmp, this.tmp2, Math.max(0, ti - 0.05), new Vector3());
      sp.setXYZ(s * 2, head.x, head.y, head.z);
      sp.setXYZ(s * 2 + 1, tail.x, tail.y, tail.z);
    });
    sp.needsUpdate = true;
    const pm = b.points.material as PointsMaterial;
    const end = clamp01((t - (HOMING_SECONDS - 0.35)) / 0.35);
    pm.opacity = (1 - end) * (1 - 0.5 * (landed / n));
    pm.size = 0.0075 * (1 - 0.45 * clamp01((t - OUT_S) / (TURN_S + HOME_S)));
    (b.streaks.material as LineBasicMaterial).opacity = 0.9 * clamp01(1 - t / OUT_S);
  }
}
