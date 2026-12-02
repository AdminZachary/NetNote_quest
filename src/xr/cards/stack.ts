/**
 * Several cards in the air, arranged like windows on a desk but in space:
 *   - edge snap: let a card go touching another card (or with an edge near one of its edges) and it
 *     is drawn to it, edge to edge, in the same plane (a group, side by side or one above the other);
 *   - stack: let it go right over another card and it goes on top of it, like a deck: the front card
 *     is clear, the ones behind step back and up a little so their title strips show;
 *   - bring to front: pick a card behind (its top strip) and it glides forward into the front place
 *     while the one that was in front settles back, as windows do in the headset's own window stacks
 *     (no lift, no tilt: a short move through depth that eases out softly). Cards behind are blurred;
 *   - piles on the wall: drop a card onto one hanging there and they make a pile, stacked like a deck
 *     in the air; pinch the pile and it spreads out into a row, pinch "fold" and it stacks again.
 * Plain maths on poses (position + orientation of a card whose face looks along its local +z), so it
 * is unit-tested.
 */
import { Quaternion, Vector3 } from '@iwsdk/core';

export interface CardPose {
  p: Vector3;
  q: Quaternion;
}

export type SnapKind = 'stack' | 'left' | 'right' | 'above' | 'below';

export interface Snap {
  kind: SnapKind;
  /** where the dropped card goes (for 'stack': the deck's front slot, i.e. the other card's pose) */
  pose: CardPose;
}

/** gap left between two cards snapped edge to edge (m) */
export const SNAP_GAP = 0.014;
/** how far apart two edges may be and still snap (m) */
const SNAP_REACH = 0.09;
/** how far out of the other card's plane a card may be and still snap or stack (m) */
const PLANE_REACH = 0.22;
/** a card dropped with its centre this close to another's (fraction of its size) goes on top of it */
const STACK_REACH = 0.32;
/** a deck shows this many cards behind the front one (more are hidden right behind the last) */
export const STACK_SHOWN = 4;
/** each card behind steps up (fraction of the card height, so its title shows), back and smaller */
const STEP_UP = 0.085;
const STEP_BACK = 0.028;
const STEP_SCALE = 0.035;
/** bring to front: how long the card takes from its place to the front (s) */
export const FLIP_SECONDS = 0.42;
/** a card behind keeps this much of its top (fraction of its height) sharp: its title */
export const SHARP_TOP = 0.115;
/** snapping into place (s) */
export const SNAP_SECONDS = 0.3;

const tmp = new Vector3();

/** `p` in the frame of a card at `pose` (x right, y up, z towards you). */
export function toLocal(pose: CardPose, p: Vector3, out = new Vector3()): Vector3 {
  return out.copy(p).sub(pose.p).applyQuaternion(pose.q.clone().invert());
}

function fromLocal(pose: CardPose, x: number, y: number, z: number, out = new Vector3()): Vector3 {
  return out.set(x, y, z).applyQuaternion(pose.q).add(pose.p);
}

/**
 * Where a card of `w` × `h` let go at `p` snaps against a card at `other` of `ow` × `oh`, if anywhere:
 * on top of it (a deck) when right over it, or edge to edge when an edge is near one of its edges.
 */
export function snapTo(p: Vector3, w: number, h: number, other: CardPose, ow: number, oh: number): Snap | null {
  const l = toLocal(other, p, tmp);
  if (Math.abs(l.z) > PLANE_REACH) return null;
  if (Math.abs(l.x) < ow * STACK_REACH && Math.abs(l.y) < oh * STACK_REACH) {
    return { kind: 'stack', pose: { p: other.p.clone(), q: other.q.clone() } };
  }
  const sideGap = Math.abs(l.x) - (w + ow) / 2;
  if (Math.abs(l.y) < Math.max(h, oh) * 0.45 && sideGap > -Math.min(w, ow) * 0.4 && sideGap < SNAP_REACH) {
    const sx = Math.sign(l.x) || 1;
    // level with it when nearly level, otherwise kept at the height you put it
    const y = Math.abs(l.y) < Math.min(h, oh) * 0.18 ? 0 : l.y;
    return { kind: sx > 0 ? 'right' : 'left', pose: { p: fromLocal(other, sx * ((w + ow) / 2 + SNAP_GAP), y, 0), q: other.q.clone() } };
  }
  const upGap = Math.abs(l.y) - (h + oh) / 2;
  if (Math.abs(l.x) < Math.max(w, ow) * 0.45 && upGap > -Math.min(h, oh) * 0.4 && upGap < SNAP_REACH) {
    const sy = Math.sign(l.y) || 1;
    const x = Math.abs(l.x) < Math.min(w, ow) * 0.18 ? 0 : l.x;
    return { kind: sy > 0 ? 'above' : 'below', pose: { p: fromLocal(other, x, sy * ((h + oh) / 2 + SNAP_GAP), 0), q: other.q.clone() } };
  }
  // any other touch (overlapping a corner, or one card half over the other): pushed out the shorter
  // way and drawn to that edge, keeping as much of the edge shared as it can
  const ox = (w + ow) / 2 - Math.abs(l.x);
  const oy = (h + oh) / 2 - Math.abs(l.y);
  if (ox > -SNAP_REACH && oy > -SNAP_REACH) {
    if (ox / (w + ow) <= oy / (h + oh)) {
      const sx = Math.sign(l.x) || 1;
      const lim = (h + oh) / 2 - Math.min(h, oh) * 0.25;
      const y = Math.max(-lim, Math.min(lim, l.y));
      return { kind: sx > 0 ? 'right' : 'left', pose: { p: fromLocal(other, sx * ((w + ow) / 2 + SNAP_GAP), y, 0), q: other.q.clone() } };
    }
    const sy = Math.sign(l.y) || 1;
    const lim = (w + ow) / 2 - Math.min(w, ow) * 0.25;
    const x = Math.max(-lim, Math.min(lim, l.x));
    return { kind: sy > 0 ? 'above' : 'below', pose: { p: fromLocal(other, x, sy * ((h + oh) / 2 + SNAP_GAP), 0), q: other.q.clone() } };
  }
  return null;
}

/**
 * Where a card that has just been opened at `p` goes when it touches a card already out: edge to edge
 * with it, as if dragged there. Never into a deck (a new card is never hidden behind one or hides
 * it): right over a card, it goes beside it, on the side it leans to (the right when dead centre).
 */
export function openSnap(p: Vector3, w: number, h: number, other: CardPose, ow: number, oh: number): Snap | null {
  const s = snapTo(p, w, h, other, ow, oh);
  if (!s || s.kind !== 'stack') return s;
  const sx = toLocal(other, p, new Vector3()).x < -0.001 ? -1 : 1;
  return { kind: sx > 0 ? 'right' : 'left', pose: { p: fromLocal(other, sx * ((w + ow) / 2 + SNAP_GAP), 0, 0), q: other.q.clone() } };
}

/** The slot of the `i`-th card of a deck (0 = front) whose front card sits at `base`. */
export function stackSlot(base: CardPose, i: number, h: number): { p: Vector3; q: Quaternion; scale: number; dim: number } {
  const k = Math.min(i, STACK_SHOWN);
  const scale = 1 - STEP_SCALE * k;
  // stepped up so that the top strip of each card behind shows above the one in front of it
  const up = h * (STEP_UP * k + (1 - scale) / 2);
  return {
    p: fromLocal(base, 0, up, -STEP_BACK * k - (i > STACK_SHOWN ? 0.002 * (i - STACK_SHOWN) : 0)),
    q: base.q.clone(),
    scale,
    dim: i === 0 ? 1 : Math.max(0.35, 0.75 - 0.12 * (k - 1)),
  };
}

/**
 * Bring to front, at eased time `e` (0..1): the card glides from its slot `from` straight to the front
 * slot `to`, passing a few centimetres in front of the deck (so it never cuts through the card it
 * replaces), the way a window comes forward in a stack.
 */
export function flipPath(from: Vector3, to: Vector3, base: CardPose, _h: number, e: number, out = new Vector3()): Vector3 {
  const k = Math.min(1, Math.max(0, e));
  out.copy(from).lerp(to, k);
  const toward = new Vector3(0, 0, 1).applyQuaternion(base.q);
  // it comes forward out of the deck first (depth leads), then settles down into place
  const depth = tmp.copy(to).sub(from).dot(toward);
  const lead = 1 - (1 - k) ** 3;
  return out.addScaledVector(toward, depth * (lead - k) + 0.05 * Math.sin(Math.PI * k));
}

/** A soft ease out (no overshoot): fast at first, then settling, like a damped spring. */
export const easeOutQuint = (t: number): number => 1 - (1 - Math.min(1, Math.max(0, t))) ** 5;

export const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Ease out with a small overshoot: the magnetic pull that settles a snapped card. */
export function easeOutBack(t: number): number {
  const c1 = 1.4;
  const c3 = c1 + 1;
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2;
}

/**
 * The decks: each an ordered list of cards, front first, standing where its first card was. A card is
 * in at most one deck.
 */
export class Decks<T> {
  readonly decks: { base: CardPose; cards: T[] }[] = [];

  of(c: T): { base: CardPose; cards: T[] } | undefined {
    return this.decks.find((d) => d.cards.includes(c));
  }

  /** Put `c` on top of the deck `under` is in (a new deck standing at `base` if it is in none). */
  put(c: T, under: T, base: CardPose): void {
    this.remove(c);
    let d = this.of(under);
    if (!d) {
      d = { base: { p: base.p.clone(), q: base.q.clone() }, cards: [under] };
      this.decks.push(d);
    }
    d.cards.unshift(c);
  }

  /** Take `c` out of its deck; a deck left with one card is a deck no more. */
  remove(c: T): void {
    const d = this.of(c);
    if (!d) return;
    d.cards.splice(d.cards.indexOf(c), 1);
    if (d.cards.length < 2) this.decks.splice(this.decks.indexOf(d), 1);
  }

  /** Bring `c` to the front of its deck; the others keep their order behind it. */
  front(c: T): boolean {
    const d = this.of(c);
    if (!d || d.cards[0] === c) return false;
    d.cards.splice(d.cards.indexOf(c), 1);
    d.cards.unshift(c);
    return true;
  }

  clear(): void {
    this.decks.length = 0;
  }

  isBehind(c: T): boolean {
    const d = this.of(c);
    return !!d && d.cards[0] !== c;
  }
}

/** Where card `i` of a pile of `n` hangs on the wall, relative to the pile's spot. */
export interface PileSlot {
  /** degrees along the wall (positive = to the right) */
  daz: number;
  /** metres up */
  dh: number;
  /** metres towards you (off the wall) */
  dr: number;
  /** roll about the card's own axis (radians, positive = anticlockwise) */
  roll: number;
}

const D2R = Math.PI / 180;

/**
 * A folded pile, stacked the same way as a deck in the air: the top card (0) in front and clear, each
 * card behind stepped up (so its title strip shows), back towards the wall, smaller and dimmer.
 */
export function pileStackSlot(i: number, ch: number): PileSlot & { scale: number; dim: number } {
  const k = Math.min(i, STACK_SHOWN);
  const scale = 1 - STEP_SCALE * k;
  return {
    daz: 0,
    dh: ch * (STEP_UP * k + (1 - scale) / 2),
    // the top card a little off the wall, the ones behind nearer to it (never into it)
    dr: STEP_BACK * (STACK_SHOWN - k) * 0.5 - (i > STACK_SHOWN ? 0.001 * (i - STACK_SHOWN) : 0),
    roll: 0,
    scale,
    dim: i === 0 ? 1 : Math.max(0.35, 0.75 - 0.12 * (k - 1)),
  };
}

/** An opened pile: a row, a little off the wall so it hangs over its neighbours, in fan order. */
export function spreadSlot(i: number, n: number, cw: number, radius: number): PileSlot {
  const x = ((n - 1) / 2 - i) * (cw + 0.025);
  return { daz: x / radius / D2R, dh: 0, dr: 0.12, roll: 0 };
}

/** Is a card let go at `s` (wall degrees and metres) on top of one hanging at `o`? */
export function onTopOf(s: { az: number; h: number }, o: { az: number; h: number }, cw: number, ch: number, radius: number): boolean {
  return Math.abs(s.az - o.az) * D2R * radius < cw * 0.42 && Math.abs(s.h - o.h) < ch * 0.42;
}
