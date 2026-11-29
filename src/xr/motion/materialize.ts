/**
 * How a card comes and goes, so you always see where a note lives in the network:
 *
 *   arrive    four thin lines run from the note's star to the corners of the card as it flies out,
 *             the glass draws its outline, then fills in from the top behind a scan line
 *   leave     the card breaks into a small cloud of points that streams back into its star
 *
 * Both are short (≈ 0.35 s and 0.55 s), happen where you are already looking, and are skipped
 * entirely when "reduce motion" is on. Pure timing helpers are exported for the unit tests.
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Group,
  LineBasicMaterial,
  LineSegments,
  Points,
  PointsMaterial,
  Vector3,
  type Mesh,
} from '@iwsdk/core';
import { easeInOut, easeOutCubic } from './ease';

export const ARRIVE_SECONDS = 0.36;
export const LEAVE_SECONDS = 0.55;
const POINTS = 220;

const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

let dot: CanvasTexture | null = null;
/** A soft round dot for point clouds (points are square without it). Shared, made once. */
export function dotTexture(): CanvasTexture | null {
  if (dot || typeof document === 'undefined') return dot;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  if (!g) return null;
  const r = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.45, 'rgba(255,255,255,0.8)');
  r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 32, 32);
  dot = new CanvasTexture(c);
  return dot;
}

/**
 * The arrival at `t` seconds: how strong the outline is, how far the glass has filled in (0..1, top
 * down), how visible the text is, and how strong the threads from the star are.
 */
export function arrival(t: number): { outline: number; fill: number; text: number; threads: number } {
  const k = t / ARRIVE_SECONDS;
  if (k >= 1) return { outline: 0, fill: 1, text: 1, threads: 0 };
  const outline = k < 0.3 ? k / 0.3 : 1 - clamp01((k - 0.7) / 0.3);
  const fill = easeOutCubic(clamp01((k - 0.2) / 0.65));
  const text = easeOutCubic(clamp01((k - 0.45) / 0.55));
  const threads = k < 0.5 ? 0.7 : 0.7 * (1 - (k - 0.5) / 0.5);
  return { outline, fill, text, threads };
}

/** Where a leaving point is at `t` (0..1) of its own trip from `a` to the star `b`, lifted by `lift`. */
export function streamPoint(a: Vector3, b: Vector3, lift: number, t: number, out: Vector3): Vector3 {
  const k = easeInOut(t);
  out.lerpVectors(a, b, k);
  out.y += Math.sin(Math.PI * k) * lift;
  return out;
}

interface Arrival {
  card: Mesh;
  star: () => Vector3 | null;
  born: number;
  lines: LineSegments;
}

interface Leaving {
  points: Points;
  from: Float32Array;
  lift: Float32Array;
  delay: Float32Array;
  star: Vector3;
  born: number;
}

export class Materializer {
  /** the clock (replaceable, so a test can hold an arrival still and look at it) */
  static now = (): number => performance.now();
  readonly group = new Group();
  private arrivals: Arrival[] = [];
  private leaving: Leaving[] = [];
  private tmp = new Vector3();

  constructor() {
    this.group.name = 'materialize';
  }

  /** Lines from the star to the card's corners while it arrives. `star` is read every frame. */
  arrive(card: Mesh, star: () => Vector3 | null, color: string): void {
    this.drop(card);
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(new Float32Array(8 * 3), 3));
    const mat = new LineBasicMaterial({ color: new Color(color), transparent: true, opacity: 0, depthWrite: false, blending: AdditiveBlending });
    const lines = new LineSegments(geo, mat);
    lines.frustumCulled = false;
    lines.raycast = () => {};
    this.group.add(lines);
    this.arrivals.push({ card, star, born: Materializer.now(), lines });
  }

  /** Seconds since `card` began to arrive, or Infinity when it is not arriving. */
  arrivalAge(card: Mesh, now = Materializer.now()): number {
    const a = this.arrivals.find((x) => x.card === card);
    return a ? (now - a.born) / 1000 : Infinity;
  }

  /** The card is gone: a cloud of points sampled over it streams back into its star. */
  leave(card: Mesh, widthM: number, heightM: number, star: Vector3, color: string): void {
    this.drop(card);
    const from = new Float32Array(POINTS * 3);
    const lift = new Float32Array(POINTS);
    const delay = new Float32Array(POINTS);
    card.updateWorldMatrix(true, false);
    const p = new Vector3();
    for (let i = 0; i < POINTS; i++) {
      // denser along the edges, so the card's outline is what you see go
      const edge = i % 3 === 0;
      let x = Math.random() - 0.5;
      let y = Math.random() - 0.5;
      if (edge) {
        if (Math.random() < 0.5) x = Math.sign(x) * 0.5;
        else y = Math.sign(y) * 0.5;
      }
      p.set(x * widthM, y * heightM, 0).applyMatrix4(card.matrixWorld);
      from.set([p.x, p.y, p.z], i * 3);
      lift[i] = 0.04 + Math.random() * 0.12;
      // the side nearest the star goes first
      delay[i] = 0.35 * clamp01(0.5 + x * Math.sign(star.x - p.x || 1)) + Math.random() * 0.1;
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(from.slice(), 3));
    const mat = new PointsMaterial({
      color: new Color(color),
      map: dotTexture(),
      size: 0.006,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    const points = new Points(geo, mat);
    points.frustumCulled = false;
    points.raycast = () => {};
    this.group.add(points);
    this.leaving.push({ points, from, lift, delay, star: star.clone(), born: Materializer.now() });
  }

  get busy(): boolean {
    return this.arrivals.length + this.leaving.length > 0;
  }

  update(): void {
    const now = Materializer.now();
    for (const a of [...this.arrivals]) {
      const t = (now - a.born) / 1000;
      const star = a.star();
      if (t >= ARRIVE_SECONDS || !star || !a.card.visible) {
        this.drop(a.card);
        continue;
      }
      const { threads } = arrival(t);
      const pos = a.lines.geometry.getAttribute('position') as BufferAttribute;
      const g = (a.card as unknown as { geometry: { parameters: { width: number; height: number } } }).geometry.parameters;
      a.card.updateWorldMatrix(true, false);
      const corners: [number, number][] = [
        [-0.5, 0.5],
        [0.5, 0.5],
        [0.5, -0.5],
        [-0.5, -0.5],
      ];
      corners.forEach(([cx, cy], i) => {
        this.tmp.set(cx * g.width, cy * g.height, 0).applyMatrix4(a.card.matrixWorld);
        pos.setXYZ(i * 2, star.x, star.y, star.z);
        pos.setXYZ(i * 2 + 1, this.tmp.x, this.tmp.y, this.tmp.z);
      });
      pos.needsUpdate = true;
      (a.lines.material as LineBasicMaterial).opacity = threads;
    }
    for (const l of [...this.leaving]) {
      const t = (now - l.born) / 1000;
      if (t >= LEAVE_SECONDS) {
        this.leaving.splice(this.leaving.indexOf(l), 1);
        l.points.removeFromParent();
        l.points.geometry.dispose();
        (l.points.material as PointsMaterial).dispose();
        continue;
      }
      const pos = l.points.geometry.getAttribute('position') as BufferAttribute;
      const a = new Vector3();
      for (let i = 0; i < POINTS; i++) {
        const k = clamp01((t / LEAVE_SECONDS - l.delay[i]!) / (1 - 0.45));
        a.set(l.from[i * 3]!, l.from[i * 3 + 1]!, l.from[i * 3 + 2]!);
        streamPoint(a, l.star, l.lift[i]!, k, this.tmp);
        pos.setXYZ(i, this.tmp.x, this.tmp.y, this.tmp.z);
      }
      pos.needsUpdate = true;
      (l.points.material as PointsMaterial).opacity = 0.9 * (1 - easeInOut(t / LEAVE_SECONDS) * 0.85);
    }
  }

  private drop(card: Mesh): void {
    const i = this.arrivals.findIndex((x) => x.card === card);
    if (i < 0) return;
    const a = this.arrivals[i]!;
    this.arrivals.splice(i, 1);
    a.lines.removeFromParent();
    a.lines.geometry.dispose();
    (a.lines.material as LineBasicMaterial).dispose();
  }
}
