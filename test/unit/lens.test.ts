import { describe, expect, it } from 'vitest';
import { Vector3 } from '@iwsdk/core';
import { cosToAxis, focusPair, LensGesture, lensView, ringFromJoints, spyglass } from '../../src/xr/interaction/lens';
import { HiddenLinks, LensRim } from '../../src/xr/graph/hidden-links';

const eye = new Vector3(0, 1.6, 0);
const gaze = new Vector3(0, 0, -1);

/** Joints of a hand making a ring of radius `R` around `c`, facing the eye (in the plane z = c.z). */
function ringJoints(c: Vector3, R: number, tipGapDeg = 20): Vector3[] {
  const at = (deg: number) => new Vector3(c.x + Math.cos((deg * Math.PI) / 180) * R, c.y + Math.sin((deg * Math.PI) / 180) * R, c.z);
  const tip = 50;
  // thumb-tip, index-tip, thumb-distal, thumb-proximal, index-distal, index-intermediate, index-proximal
  return [at(tip - tipGapDeg), at(tip), at(-60), at(-150), at(100), at(150), at(200)];
}

describe('the finger ring', () => {
  const c = new Vector3(0, 1.6, -0.25);

  it('is read from thumb and index joints: centre, hole radius and a normal through the hole', () => {
    const r = ringFromJoints(ringJoints(c, 0.026));
    expect(r).not.toBeNull();
    expect(r!.centre.distanceTo(c)).toBeLessThan(0.006);
    expect(r!.radius).toBeGreaterThan(0.012);
    expect(r!.radius).toBeLessThan(0.026);
    expect(Math.abs(r!.normal.z)).toBeGreaterThan(0.95);
  });

  it('needs the tips to touch, and a real hole (not a fist or a flat pinch)', () => {
    expect(ringFromJoints(ringJoints(c, 0.026, 120))).toBeNull(); // tips apart: an open hand
    expect(ringFromJoints(ringJoints(c, 0.011))).toBeNull(); // a fist: no hole to look through
    expect(ringFromJoints(ringJoints(c, 0.026).slice(0, 4))).toBeNull();
  });

  it('holds on with slightly parted tips once it is up', () => {
    const j = ringJoints(c, 0.026, 70); // chord ≈ 3 cm
    expect(ringFromJoints(j, false)).toBeNull();
    expect(ringFromJoints(j, true)).not.toBeNull();
  });
});

describe('looking through the ring', () => {
  const ring = { centre: new Vector3(0, 1.6, -0.25), radius: 0.018, normal: new Vector3(0, 0, 1) };

  it('makes a cone from the eye through the hole, a little wider than the hole', () => {
    const v = lensView(eye, gaze, ring)!;
    expect(v).not.toBeNull();
    expect(v.dir.z).toBeCloseTo(-1, 5);
    const exact = Math.atan(0.018 / 0.25);
    expect(v.half).toBeGreaterThan(exact);
    expect(v.cosInner).toBeGreaterThan(v.cosOuter);
  });

  it('only counts when held up in front of the eye and facing it', () => {
    expect(lensView(eye, gaze, { ...ring, centre: new Vector3(0, 1.6, -0.7) })).toBeNull(); // arm's length
    expect(lensView(eye, gaze, { ...ring, centre: new Vector3(0.3, 1.6, -0.1) })).toBeNull(); // off to the side
    expect(lensView(eye, gaze, { ...ring, normal: new Vector3(1, 0, 0) })).toBeNull(); // edge on
    expect(lensView(eye, gaze, { ...ring, normal: new Vector3(0, 0, -1) })).not.toBeNull(); // either side of the hand
  });

  it('a controller held up with the grip pressed is a spyglass', () => {
    expect(spyglass(eye, gaze, new Vector3(0, 1.58, -0.15))).not.toBeNull();
    expect(spyglass(eye, gaze, new Vector3(0, 1.0, -0.4))).toBeNull();
  });

  it('picks the hidden pair whose thread passes closest to the middle', () => {
    const v = lensView(eye, gaze, ring)!;
    const pairs = [
      { a: new Vector3(-1, 2.2, -2), b: new Vector3(1, 2.2, -2) }, // well above the view
      { a: new Vector3(-0.3, 1.62, -2), b: new Vector3(0.3, 1.65, -2) }, // straight through it
      { a: new Vector3(-0.3, 1.5, -2), b: new Vector3(0.3, 1.52, -2) }, // near the edge
    ];
    expect(focusPair(eye, v, pairs)).toBe(1);
    expect(focusPair(eye, v, [pairs[0]!])).toBe(-1);
    expect(cosToAxis(eye, v.dir, new Vector3(0, 1.6, -3))).toBeCloseTo(1, 6);
  });
});

describe('holding the gesture', () => {
  const ring = { centre: new Vector3(0, 1.6, -0.25), radius: 0.018, normal: new Vector3(0, 0, 1) };

  it('comes up after a steady moment, ignores a one-frame slip, and goes down when you let go', () => {
    const g = new LensGesture();
    expect(g.update(ring, 1 / 72)).toBe(false); // passing your hand by your face does nothing
    for (let i = 0; i < 10; i++) g.update(ring, 1 / 72);
    expect(g.active).toBe(true);
    expect(g.update(null, 1 / 72)).toBe(true); // a finger slips for a frame
    expect(g.update(ring, 1 / 72)).toBe(true);
    for (let i = 0; i < 20; i++) g.update(null, 1 / 72);
    expect(g.active).toBe(false);
    expect(g.ring).toBeNull();
  });

  it('smooths the ring against tracking jitter', () => {
    const g = new LensGesture();
    g.update(ring, 0.2);
    g.update({ ...ring, centre: new Vector3(0, 1.62, -0.25) }, 1 / 72);
    expect(g.ring!.centre.y).toBeGreaterThan(1.6);
    expect(g.ring!.centre.y).toBeLessThan(1.62);
  });
});

describe('the hidden threads', () => {
  it('draw nothing (and cannot be hit) while the lens is down', () => {
    const h = new HiddenLinks();
    const pos = [new Vector3(0, 0, 0), new Vector3(1, 0, 0), new Vector3(0, 1, 0)];
    h.set([
      [0, 1],
      [1, 2],
    ]);
    expect(h.count).toBe(2);
    h.update(pos, eye, gaze, 0.99, 0.995, 0, -1, 1 / 72, false);
    expect(h.group.visible).toBe(false);
    h.update(pos, eye, gaze, 0.99, 0.995, 1, 0, 1 / 72, false);
    expect(h.group.visible).toBe(true);
    for (const m of h.group.children) expect((m as unknown as { raycast: () => void }).raycast.toString()).toMatch(/\{\s*\}/);
    h.set([]);
    expect(h.group.children.length).toBe(0);
    h.dispose();
  });

  it('the rim sits on the ring and faces you', () => {
    const rim = new LensRim();
    rim.place(new Vector3(0, 1.6, -0.25), 0.018, eye, 1, 0);
    expect(rim.mesh.visible).toBe(true);
    const n = new Vector3(0, 0, 1).applyQuaternion(rim.mesh.quaternion);
    expect(n.z).toBeGreaterThan(0.99);
    rim.place(new Vector3(0, 1.6, -0.25), 0.018, eye, 0, 0);
    expect(rim.mesh.visible).toBe(false);
  });
});
