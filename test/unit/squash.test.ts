import { describe, expect, it } from 'vitest';
import { Vector3 } from '@iwsdk/core';
import { handShape, SquashDetector } from '../../src/xr/interaction/squash';

/** A flat hand at height `y`, fingers pointing forward (-z), palm facing down (or up). */
function flatHand(y: number, x = 0, up = false): Vector3[] {
  const s = up ? -1 : 1;
  return [
    new Vector3(x, y, 0), // wrist
    new Vector3(x - 0.03 * s, y, -0.08), // index metacarpal
    new Vector3(x + 0.03 * s, y, -0.08), // pinky metacarpal
    new Vector3(x, y, -0.09), // middle metacarpal
    new Vector3(x, y, -0.18), // middle tip
  ];
}

/** A hand on its side (as in a clap), fingers forward. */
function sideHand(x: number): Vector3[] {
  return [new Vector3(x, 1.2, 0), new Vector3(x, 1.23, -0.08), new Vector3(x, 1.17, -0.08), new Vector3(x, 1.2, -0.09), new Vector3(x, 1.2, -0.18)];
}

describe('squash (both hands pressing a stack flat)', () => {
  it('hands one above the other, palms flat, brought together quickly: one squash, pointing where the fingers point', () => {
    const d = new SquashDetector();
    let got = null;
    for (let i = 0; i <= 10; i++) {
      const gap = 0.2 - i * 0.017;
      const r = d.feed(i * 40, handShape(flatHand(1.2 + gap / 2)), handShape(flatHand(1.2 - gap / 2, 0.01, true)));
      if (r) got = r;
    }
    expect(got).not.toBeNull();
    expect(got!.dir.z).toBeLessThan(-0.9);
    expect(got!.at.y).toBeCloseTo(1.2, 1);
  });
  it('not a squash: too slow, side by side, or hands on their side (a clap)', () => {
    const slow = new SquashDetector();
    let r = null;
    for (let i = 0; i <= 10; i++) {
      const gap = 0.2 - i * 0.017;
      r ??= slow.feed(i * 200, handShape(flatHand(1.2 + gap / 2)), handShape(flatHand(1.2 - gap / 2, 0, true)));
    }
    expect(r).toBeNull();
    const clap = new SquashDetector();
    for (let i = 0; i <= 10; i++) r ??= clap.feed(i * 40, handShape(sideHand(0.15 - i * 0.014)), handShape(sideHand(-0.15 + i * 0.014)));
    expect(r).toBeNull();
    expect(SquashDetector.stacked(handShape(sideHand(0.03)), handShape(sideHand(-0.03)))).toBe(false);
    expect(SquashDetector.stacked(handShape(flatHand(1.3)), handShape(flatHand(1.1, 0, true)))).toBe(true);
    // side by side, flat
    expect(SquashDetector.stacked(handShape(flatHand(1.2, 0.2)), handShape(flatHand(1.2, -0.2)))).toBe(false);
  });
});
