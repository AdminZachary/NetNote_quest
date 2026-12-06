/**
 * A closed fist, from the hand's joints: the two-hand "pull" gesture (both fists, then move them apart
 * or together) is made with fists so it can never be mistaken for a pinch at a star or a panel.
 *
 * Each finger's curl is how far its tip is from the wrist, measured in lengths of the palm (wrist to
 * that finger's knuckle): about 1.8 held straight, 1.5 relaxed, under 1 curled into the palm.
 */
import type { Vector3 } from '@iwsdk/core';

const FINGERS = ['index', 'middle', 'ring', 'pinky'] as const;

/** The joints `isFist` reads, in order: the wrist, then each finger's knuckle and tip. */
export const FIST_JOINTS = ['wrist', ...FINGERS.flatMap((f) => [`${f}-finger-phalanx-proximal`, `${f}-finger-tip`])];

/** Tip-to-wrist over knuckle-to-wrist. */
export function curl(wrist: Vector3, knuckle: Vector3, tip: Vector3): number {
  return tip.distanceTo(wrist) / Math.max(1e-4, knuckle.distanceTo(wrist));
}

/**
 * Is the hand a fist? `joints` as FIST_JOINTS lists them. `was` is the last answer: it takes a little
 * more opening to let go than closing to make one, so a held fist does not flicker.
 */
export function isFist(joints: readonly Vector3[], was: boolean): boolean {
  const w = joints[0]!;
  // (letting go used to need the fingers back past 1.35: a hand opened loosely, or one the tracker
  // still sees half curled, kept holding the panel)
  const limit = was ? 1.25 : 1.15;
  let curled = 0;
  for (let i = 0; i < FINGERS.length; i++) {
    if (curl(w, joints[1 + i * 2]!, joints[2 + i * 2]!) < limit) curled++;
  }
  return curled >= 3;
}

/**
 * Is the hand clearly open (most fingers out, about straight)? A new grab waits for this after the
 * last one, so a hand that only loosened a little, or a tracker unsure of the fingers, cannot pick the
 * panel straight up again.
 */
export function isOpen(joints: readonly Vector3[]): boolean {
  const w = joints[0]!;
  let open = 0;
  for (let i = 0; i < FINGERS.length; i++) {
    if (curl(w, joints[1 + i * 2]!, joints[2 + i * 2]!) > 1.35) open++;
  }
  return open >= 3;
}
