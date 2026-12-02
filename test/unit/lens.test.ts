import { describe, expect, it } from 'vitest';
import { Vector3 } from '@iwsdk/core';
import { BEAM_HALF, beamView, cosToAxis, focusPair, LensGesture, ringFromJoints, spyglass } from '../../src/xr/interaction/lens';
import { HiddenLinks, LensRim } from '../../src/xr/graph/hidden-links';
import { LumenBeam } from '../../src/xr/graph/beam';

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

describe('the light from the ring', () => {
  const ring = { centre: new Vector3(0.1, 1.3, -0.35), radius: 0.018, normal: new Vector3(0, 0, 1) };

  it('shines from the ring, along the hole and away from you, in a soft cone', () => {
    const v = beamView(eye, ring)!;
    expect(v).not.toBeNull();
    expect(v.from.distanceTo(ring.centre)).toBeLessThan(1e-9);
    expect(v.dir.z).toBeLessThan(-0.9); // away from you, whichever way the normal was read
    expect(v.half).toBeCloseTo(BEAM_HALF, 9);
    expect(v.cosInner).toBeGreaterThan(v.cosOuter);
  });

  it('works wherever the hand is held (no need to raise it to the eye), but not right at the face', () => {
    expect(beamView(eye, { ...ring, centre: new Vector3(0.2, 1.1, -0.5) })).not.toBeNull(); // hand down at your side
    expect(beamView(eye, { ...ring, normal: new Vector3(0, 0, -1) })!.dir.z).toBeLessThan(-0.9); // either side of the hand
    expect(beamView(eye, { ...ring, centre: new Vector3(0, 1.6, -0.05) })).toBeNull(); // at the eye
  });

  it('is not made by a pinch held side on, the way you point at something', () => {
    expect(beamView(eye, ring, gaze)).not.toBeNull(); // the ring faces out the way you look
    expect(beamView(eye, { ...ring, normal: new Vector3(1, 0, 0) }, gaze)).toBeNull(); // its loop side on
    expect(beamView(eye, { ...ring, normal: new Vector3(0.85, 0, -0.53) }, gaze)).toBeNull(); // turned well aside
  });

  it('a controller held up near your face with the grip pressed is a small lamp', () => {
    expect(spyglass(eye, gaze, new Vector3(0, 1.58, -0.15))).not.toBeNull();
    expect(spyglass(eye, gaze, new Vector3(0, 1.0, -0.4))).toBeNull();
  });

  it('picks the hidden pair whose thread passes closest to the middle of the light', () => {
    const v = beamView(eye, { ...ring, centre: new Vector3(0, 1.6, -0.25) })!;
    const pairs = [
      { a: new Vector3(-1, 2.6, -2), b: new Vector3(1, 2.6, -2) }, // well above the light
      { a: new Vector3(-0.3, 1.62, -2), b: new Vector3(0.3, 1.65, -2) }, // straight through it
      { a: new Vector3(-0.3, 1.3, -2), b: new Vector3(0.3, 1.32, -2) }, // near the edge
    ];
    expect(focusPair(v, pairs)).toBe(1);
    expect(focusPair(v, [pairs[0]!])).toBe(-1);
    expect(cosToAxis(v.from, v.dir, new Vector3(0, 1.6, -3))).toBeCloseTo(1, 6);
  });
});

describe('holding the gesture', () => {
  const ring = { centre: new Vector3(0, 1.6, -0.25), radius: 0.018, normal: new Vector3(0, 0, 1) };

  it('comes up after a steady moment, ignores a one-frame slip, and goes down when you let go', () => {
    const g = new LensGesture();
    expect(g.update(ring, 1 / 72)).toBe(false); // passing your hand by does nothing
    expect(g.charge).toBeGreaterThan(0); // but the light starts gathering on the ring
    for (let i = 0; i < 20; i++) g.update(ring, 1 / 72);
    expect(g.active).toBe(true);
    expect(g.charge).toBe(1);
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

describe('the light itself', () => {
  const ring = { centre: new Vector3(0.1, 1.3, -0.35), radius: 0.018 };
  const beam = { from: ring.centre, dir: new Vector3(0, 0.2, -1).normalize(), half: BEAM_HALF };

  it('gathers on the ring first, then shines along the beam; nothing is drawn while it is off', () => {
    const b = new LumenBeam();
    b.update(null, 0, 0, null, 0, eye, 1 / 72, false);
    expect(b.shown).toBe(false);
    b.update(null, 0, 0, ring, 0.5, eye, 1 / 72, false); // the ring is being made
    expect(b.shown).toBe(true);
    b.update(beam, 1, 0, ring, 1, eye, 1 / 72, false);
    expect(b.shown).toBe(true);
    const cone = b.group.children[0]!;
    expect(cone.position.distanceTo(ring.centre)).toBeLessThan(1e-9);
    expect(new Vector3(0, 1, 0).applyQuaternion(cone.quaternion).dot(beam.dir)).toBeGreaterThan(0.999);
    for (const o of b.group.children) expect((o as unknown as { raycast: () => void }).raycast.toString()).toMatch(/\{\s*\}/);
    b.dispose();
  });
});

describe('a pair the light rested on', () => {
  it('stays shown a moment after the light has gone', () => {
    const h = new HiddenLinks();
    const pos = [new Vector3(0, 0, 0), new Vector3(1, 0, 0)];
    h.set([[0, 1]]);
    h.update(pos, eye, gaze, 0.99, 0.995, 0, -1, 1 / 72, false, 0, 0.5);
    expect(h.group.visible).toBe(true);
    h.update(pos, eye, gaze, 0.99, 0.995, 0, -1, 1 / 72, false, 0, 0);
    expect(h.group.visible).toBe(false);
    h.dispose();
  });
});
