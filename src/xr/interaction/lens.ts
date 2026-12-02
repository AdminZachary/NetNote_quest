/**
 * Lumen: curl your thumb and index finger into a ring, anywhere you can comfortably hold it, and a
 * soft cone of golden light shines out of it. Where the light falls it shows what is normally hidden:
 * the connections your notes probably have but you have not made yet (golden dashed threads). Outside
 * the light the graph stays exactly as it was. Not a lens you look through: a light you aim.
 *
 * This file is the pure part: reading the ring from the hand joints, the cone of light it casts, and
 * which hidden pair the light falls on most squarely. With a controller, hold it up near your face
 * with the grip pressed (a small lamp).
 */
import { Vector3 } from '@iwsdk/core';

/** The joints the ring is read from, in this order (WebXR hand joint names). */
export const RING_JOINTS = [
  'thumb-tip',
  'index-finger-tip',
  'thumb-phalanx-distal',
  'thumb-phalanx-proximal',
  'index-finger-phalanx-distal',
  'index-finger-phalanx-intermediate',
  'index-finger-phalanx-proximal',
] as const;

export interface LensRing {
  /** middle of the hole */
  centre: Vector3;
  /** radius of the hole you see through, in metres (joint centres minus the finger's thickness) */
  radius: number;
  /** unit vector through the hole */
  normal: Vector3;
}

export interface LensView {
  /** where the light comes from: the middle of the ring */
  from: Vector3;
  /** unit vector along the light */
  dir: Vector3;
  /** cos of the half angle where the reveal ends (soft edge from inner to outer) */
  cosOuter: number;
  cosInner: number;
  /** half angle, radians */
  half: number;
}

/** a ring this close to the eye is too near the face to cast from (and its tracking is poor) */
export const BEAM_MIN = 0.1;
/** half angle of the light: wide enough that a hand need not be still, narrow enough to aim */
export const BEAM_HALF = (15 * Math.PI) / 180;

/** roughly half a finger: joint positions are on the bone, the hole's edge is the skin */
const FINGER = 0.008;
const deg = (d: number): number => (d * Math.PI) / 180;

/**
 * The ring made by thumb and index finger, or null when they do not make one: the tips must touch
 * (a little looser once the lens is up, so it does not flicker) and leave a real hole between them,
 * unlike a plain pinch or a fist.
 */
export function ringFromJoints(j: readonly Vector3[], holding = false): LensRing | null {
  if (j.length < RING_JOINTS.length) return null;
  const [thumbTip, indexTip, thumbDistal, thumbProx, indexDistal, indexMid, indexProx] = j as Vector3[];
  if (thumbTip!.distanceTo(indexTip!) > (holding ? 0.04 : 0.028)) return null;
  // the loop: along the index finger to its tip, across to the thumb tip and back down the thumb
  const loop = [indexProx!, indexMid!, indexDistal!, indexTip!, thumbTip!, thumbDistal!, thumbProx!];
  const centre = new Vector3();
  for (const p of loop) centre.add(p);
  centre.multiplyScalar(1 / loop.length);
  let r = 0;
  for (const p of loop) r += p.distanceTo(centre);
  const radius = r / loop.length - FINGER;
  if (radius < (holding ? 0.006 : 0.009) || radius > 0.06) return null;
  // Newell's method: the normal of a bent polygon
  const n = new Vector3();
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    n.x += (a.y - b.y) * (a.z + b.z);
    n.y += (a.z - b.z) * (a.x + b.x);
    n.z += (a.x - b.x) * (a.y + b.y);
  }
  if (n.lengthSq() < 1e-12) return null;
  return { centre, radius, normal: n.normalize() };
}

/**
 * The cone of light a ring casts: from its middle, along the hole and away from you (the ring's
 * normal, leant a little (15 %) towards the line from your eye, which tracking reads steadily
 * even when the ring is turned almost edge on). Null when the ring is too close to the face, or
 * (given where you look) turned side on to it.
 */
export function beamView(eye: Vector3, ring: LensRing, gaze: Vector3 | null = null): LensView | null {
  const d = ring.centre.clone().sub(eye);
  const dist = d.length();
  if (dist < BEAM_MIN) return null;
  d.multiplyScalar(1 / dist);
  const n = ring.normal.clone();
  if (n.dot(d) < 0) n.negate();
  // the ring must face out the way you look (within 45°): a pinch made to point at something holds
  // its little loop side on, so it is never taken for the light
  if (gaze && Math.abs(n.dot(gaze)) < 0.7) return null;
  const dir = n.multiplyScalar(0.85).addScaledVector(d, 0.15).normalize();
  const half = BEAM_HALF;
  return { from: ring.centre.clone(), dir, half, cosOuter: Math.cos(half), cosInner: Math.cos(half * 0.6) };
}

/** A controller held up near your face with the grip pressed: a small lamp, shining where you look past it. */
export function spyglass(eye: Vector3, gaze: Vector3, grip: Vector3): LensRing | null {
  const d = grip.clone().sub(eye);
  const dist = d.length();
  if (dist > 0.32 || dist < 0.04) return null;
  if (d.normalize().dot(gaze) < Math.cos(deg(40))) return null;
  return { centre: grip.clone(), radius: 0.03, normal: d };
}

/** How squarely `p` lies in the view: the cos of its angle from the axis. */
export function cosToAxis(eye: Vector3, dir: Vector3, p: Vector3): number {
  const v = p.clone().sub(eye);
  const l = v.length();
  return l < 1e-6 ? 1 : v.dot(dir) / l;
}

/**
 * The pair the light falls on most squarely: the one whose thread passes closest to the middle of
 * the beam, if any part of it is inside. Returns its index, or -1.
 */
export function focusPair(view: LensView, pairs: readonly { a: Vector3; b: Vector3 }[]): number {
  const eye = view.from;
  let best = -1;
  let bestCos = view.cosOuter;
  const p = new Vector3();
  for (let i = 0; i < pairs.length; i++) {
    const { a, b } = pairs[i]!;
    for (let k = 0; k <= 10; k++) {
      p.lerpVectors(a, b, k / 10);
      const c = cosToAxis(eye, view.dir, p);
      if (c > bestCos) {
        bestCos = c;
        best = i;
      }
    }
  }
  return best;
}

/**
 * Holding the gesture: it takes a moment of a steady ring for the light to come on (the light gathers
 * on the ring meanwhile, so you see it was understood; a hand passing by does nothing), and a moment
 * without it to go off (so a finger slipping for a frame does not put it out). The ring itself is
 * smoothed against hand-tracking jitter.
 */
export class LensGesture {
  active = false;
  /** seconds the lens has been up */
  age = 0;
  ring: LensRing | null = null;
  /** 0–1 while a ring is being held but the light is not on yet (the gathering), 1 once it is */
  get charge(): number {
    return this.active ? 1 : Math.min(1, this.seen / this.onAfter);
  }
  private seen = 0;
  private lost = 0;

  constructor(
    private readonly onAfter = 0.22,
    private readonly offAfter = 0.18,
  ) {}

  /** Feed one frame. Returns true while the lens is up. */
  update(ring: LensRing | null, dt: number): boolean {
    if (ring) {
      this.seen += dt;
      this.lost = 0;
      if (!this.ring) this.ring = { centre: ring.centre.clone(), radius: ring.radius, normal: ring.normal.clone() };
      else {
        const k = 0.45;
        this.ring.centre.lerp(ring.centre, k);
        this.ring.radius += (ring.radius - this.ring.radius) * k;
        this.ring.normal.lerp(ring.normal.dot(this.ring.normal) < 0 ? ring.normal.clone().negate() : ring.normal, k).normalize();
      }
      if (!this.active && this.seen >= this.onAfter) {
        this.active = true;
        this.age = 0;
      }
    } else {
      this.lost += dt;
      this.seen = 0;
      if (this.active && this.lost >= this.offAfter) this.active = false;
      if (!this.active) this.ring = null;
    }
    if (this.active) this.age += dt;
    return this.active;
  }
}
