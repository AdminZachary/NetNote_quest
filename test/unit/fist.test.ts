import { Vector3 } from '@iwsdk/core';
import { describe, expect, it } from 'vitest';
import { FIST_JOINTS, isFist, isOpen } from '../../src/xr/interaction/fist';

/** A hand with the wrist at the origin, knuckles 9 cm out, and each fingertip at `tip` cm from the wrist. */
const hand = (tips: number[]): Vector3[] => {
  const out = [new Vector3()];
  tips.forEach((t, i) => {
    const x = (i - 1.5) * 0.02;
    out.push(new Vector3(x, 0.09, 0), new Vector3(x, t / 100, 0));
  });
  return out;
};

describe('fist', () => {
  it('reads the joints it asks for', () => {
    expect(FIST_JOINTS.length).toBe(9);
    expect(FIST_JOINTS[0]).toBe('wrist');
  });
  it('an open hand is not a fist, a closed one is', () => {
    expect(isFist(hand([17, 18, 17, 15]), false)).toBe(false);
    expect(isFist(hand([14, 14, 13.5, 12]), false)).toBe(false); // relaxed
    expect(isFist(hand([7, 7, 7.5, 7]), false)).toBe(true);
  });
  it('three curled fingers are enough; letting go takes a little more opening', () => {
    expect(isFist(hand([16, 7, 7, 7]), false)).toBe(true);
    expect(isFist(hand([11, 11, 11, 11]), false)).toBe(false);
    expect(isFist(hand([11, 11, 11, 11]), true)).toBe(true);
  });
  it('a hand opened loosely lets go (it no longer keeps holding)', () => {
    expect(isFist(hand([12, 12, 12, 12]), true)).toBe(false);
    expect(isFist(hand([12, 7, 7, 7]), true)).toBe(true);
  });
  it('a new grab waits for a hand clearly open', () => {
    expect(isOpen(hand([17, 18, 17, 15]))).toBe(true);
    expect(isOpen(hand([14, 14, 13.5, 12]))).toBe(true); // relaxed
    expect(isOpen(hand([12, 12, 12, 12]))).toBe(false); // only loosened
    expect(isOpen(hand([7, 7, 7.5, 7]))).toBe(false);
  });
});
