/**
 * A finger flick: the thumb holds the middle finger back, then lets it go so the finger snaps out
 * (as you would flick a crumb off a table). Told apart from letting go of a pinch (the finger opens
 * slowly) and from swinging the whole hand (the wrist moves, the finger does not move against it).
 * Fed the hand's joints every frame.
 */
import { Vector3 } from '@iwsdk/core';

export const FLICK_JOINTS = ['wrist', 'thumb-tip', 'middle-finger-metacarpal', 'middle-finger-tip'] as const;

/** the fingertip must shoot out at least this fast against the wrist (m/s) */
export const FLICK_SPEED = 1.2;
/** the thumb was holding the finger: tips this close (m) ... */
const HELD = 0.03;
/** ... a moment ago (ms) */
const HELD_MS = 260;
/** and they are apart now (m) */
const OPEN = 0.045;
/** the hand as a whole moves slower than this (m/s): a flick, not a swing */
const WRIST_MAX = 1.1;
/** the speed is measured over about this long (ms) */
const WINDOW_MS = 25;
const COOLDOWN_MS = 700;

interface Sample {
  t: number;
  gap: number;
  rel: Vector3;
  wrist: Vector3;
}

export interface Flick {
  /** where the finger points as it snaps out (unit vector, world) */
  dir: Vector3;
  /** the fingertip */
  at: Vector3;
  /** how fast the fingertip went against the wrist (m/s) */
  speed: number;
}

export class FlickDetector {
  private trace: Sample[] = [];
  private last = -1e9;

  reset(): void {
    this.trace = [];
  }

  /** One frame: the joints in FLICK_JOINTS order (or null when the hand is not tracked). */
  feed(t: number, j: Vector3[] | null): Flick | null {
    if (!j || j.length < 4) {
      this.trace = [];
      return null;
    }
    const [wrist, thumb, meta, tip] = j as [Vector3, Vector3, Vector3, Vector3];
    const gap = thumb.distanceTo(tip);
    this.trace.push({ t, gap, rel: tip.clone().sub(wrist), wrist: wrist.clone() });
    while (this.trace.length > 2 && t - this.trace[0]!.t > HELD_MS) this.trace.shift();
    if (t - this.last < COOLDOWN_MS || gap < OPEN) return null;
    // the speed over the last few frames (at least two samples apart)
    let k = this.trace.length - 2;
    while (k > 0 && t - this.trace[k]!.t < WINDOW_MS) k--;
    const from = this.trace[k];
    if (!from || from.t >= t) return null;
    const dt = (t - from.t) / 1000;
    const now = this.trace[this.trace.length - 1]!;
    const speed = now.rel.distanceTo(from.rel) / dt;
    const wristSpeed = now.wrist.distanceTo(from.wrist) / dt;
    if (speed < FLICK_SPEED || wristSpeed > WRIST_MAX) return null;
    // the finger is snapping out (getting longer), not curling in
    if (now.rel.length() <= from.rel.length()) return null;
    if (!this.trace.some((s) => s.gap < HELD)) return null;
    this.last = t;
    this.trace = [];
    return { dir: tip.clone().sub(meta).normalize(), at: tip.clone(), speed };
  }
}
