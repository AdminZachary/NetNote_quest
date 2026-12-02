/**
 * Squash: both hands flat, one above the other, fingers pointing at a stack of cards, then brought
 * together like a vertical clap, as if pressing the stack flat. It closes the whole stack.
 *
 * Told apart from the clap (the hands meet side by side, palms facing sideways) by the hands being
 * stacked one above the other with their palms facing up and down. Fed the hands' joints every frame.
 */
import { Vector3 } from '@iwsdk/core';

export const SQUASH_JOINTS = ['wrist', 'index-finger-metacarpal', 'pinky-finger-metacarpal', 'middle-finger-metacarpal', 'middle-finger-tip'] as const;

export interface HandShape {
  /** the middle of the palm */
  palm: Vector3;
  /** where the fingers point (unit) */
  point: Vector3;
  /** how flat the palm lies: 1 = facing straight up or down, 0 = on its side */
  flat: number;
}

/** The shape of a hand from its joints in SQUASH_JOINTS order. */
export function handShape(j: Vector3[]): HandShape {
  const [wrist, index, pinky, meta, tip] = j as [Vector3, Vector3, Vector3, Vector3, Vector3];
  const across = index.clone().sub(pinky);
  const along = meta.clone().sub(wrist);
  const normal = across.cross(along).normalize();
  return { palm: meta.clone(), point: tip.clone().sub(meta).normalize(), flat: Math.abs(normal.y) };
}

/** the hands start at least this far apart, one above the other (m) */
const START_DY = 0.13;
/** and meet within this (m) */
const MEET_DY = 0.065;
/** never further apart sideways than this (m): stacked, not side by side */
const MAX_SIDE = 0.16;
/** palms lying at least this flat */
const FLAT = 0.5;
/** fingers of both hands pointing the same way (cosine) */
const SAME_WAY = 0.6;
/** from apart to together within this (ms) */
const WITHIN_MS = 500;
const COOLDOWN_MS = 1200;

export interface Squash {
  /** between the hands */
  at: Vector3;
  /** where the fingers point (unit) */
  dir: Vector3;
}

export class SquashDetector {
  private armed: { t: number; dy: number } | null = null;
  private last = -1e9;

  /** Are the hands held stacked, palms flat and pointing the same way (so a clap is not meant)? */
  static stacked(a: HandShape, b: HandShape): boolean {
    const side = Math.hypot(a.palm.x - b.palm.x, a.palm.z - b.palm.z);
    return a.flat > FLAT && b.flat > FLAT && side < MAX_SIDE && a.point.dot(b.point) > SAME_WAY;
  }

  /** One frame: the two hands' shapes (null when a hand is not tracked). */
  feed(t: number, a: HandShape | null, b: HandShape | null): Squash | null {
    if (!a || !b || !SquashDetector.stacked(a, b)) {
      this.armed = null;
      return null;
    }
    const dy = Math.abs(a.palm.y - b.palm.y);
    if (dy >= START_DY) {
      this.armed = { t, dy };
      return null;
    }
    if (!this.armed || t - this.armed.t > WITHIN_MS || dy > MEET_DY || t - this.last < COOLDOWN_MS) return null;
    this.armed = null;
    this.last = t;
    return { at: a.palm.clone().add(b.palm).multiplyScalar(0.5), dir: a.point.clone().add(b.point).normalize() };
  }
}
