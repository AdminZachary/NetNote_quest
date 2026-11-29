/**
 * The finger lens: curl your thumb and index finger into a ring and hold it up to your eye, the way
 * every child has made a telescope. Looking through the ring shows what is normally hidden: the
 * connections your notes probably have but you have not made yet (golden dashed threads). Outside the
 * ring the graph stays exactly as it was.
 *
 * This file is the pure part: reading the ring from the hand joints, deciding whether you are looking
 * through it, the cone of view it makes, and which hidden pair you are looking at most squarely. With
 * a controller, hold it up to your eye with the grip pressed (a spyglass).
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
  /** unit vector from the eye through the middle of the ring */
  dir: Vector3;
  /** cos of the half angle where the reveal ends (soft edge from inner to outer) */
  cosOuter: number;
  cosInner: number;
  /** half angle, radians */
  half: number;
}

/** how far from the eye a ring still counts as held up to it (a pinch at arm's length never does) */
export const LENS_REACH = 0.32;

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
 * Whether you are looking through the ring, and the cone it makes: it has to be close to the eye
 * (6 to 32 cm), in front of you (within 35° of where you look) and turned to face you. The cone is a
 * little wider than the hole really is, so a slightly shaky hand still sees something, and never so
 * narrow that nothing fits through it.
 */
export function lensView(eye: Vector3, gaze: Vector3, ring: LensRing): LensView | null {
  const d = ring.centre.clone().sub(eye);
  const dist = d.length();
  if (dist < 0.06 || dist > LENS_REACH) return null;
  d.multiplyScalar(1 / dist);
  if (d.dot(gaze) < Math.cos(deg(35))) return null;
  if (Math.abs(d.dot(ring.normal)) < 0.5) return null;
  const half = Math.min(deg(16), Math.max(deg(4), Math.atan(ring.radius / dist) * 1.25));
  return { dir: d, half, cosOuter: Math.cos(half), cosInner: Math.cos(half * 0.72) };
}

/** A controller held up to the eye with the grip pressed: a small spyglass in front of it. */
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
 * The pair you are looking at most squarely: the one whose thread passes closest to the middle of the
 * view, if any part of it is inside. Returns its index, or -1.
 */
export function focusPair(eye: Vector3, view: LensView, pairs: readonly { a: Vector3; b: Vector3 }[]): number {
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
 * Holding the gesture: it takes a moment of a steady ring to come up (so passing your hand by your
 * face does nothing), and a moment without it to go away (so a finger slipping for a frame does not
 * close it). The ring itself is smoothed against hand-tracking jitter.
 */
export class LensGesture {
  active = false;
  /** seconds the lens has been up */
  age = 0;
  ring: LensRing | null = null;
  private seen = 0;
  private lost = 0;

  constructor(
    private readonly onAfter = 0.12,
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
