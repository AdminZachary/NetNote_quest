import { Vector3 } from '@iwsdk/core';
import { describe, expect, it } from 'vitest';
import { ClapCounter } from '../../src/xr/interaction/clap';
import { FlickDetector } from '../../src/xr/interaction/flick';
import { revealAt } from '../../src/xr/motion/boot';
import { driftAt } from '../../src/xr/motion/shatter';

/** Feed hand distances one frame (14 ms) apart; returns what came out. */
const run = (c: ClapCounter, ds: number[], t0 = 0, blocked = false): (string | null)[] => ds.map((d, i) => c.feed(t0 + i * 14, d, 0.08, blocked));

describe('two claps', () => {
  it('a quick double clap counts once, as a double', () => {
    const c = new ClapCounter();
    const first = run(c, [0.3, 0.25, 0.15, 0.06, 0.05]);
    expect(first.filter(Boolean)).toEqual(['single']);
    // bounce a little apart (15 cm) and clap again 300 ms later
    const second = run(c, [0.1, 0.14, 0.15, 0.1, 0.05], 300);
    expect(second.filter(Boolean)).toEqual(['double']);
  });
  it('hands resting together do not clap again and again', () => {
    const c = new ClapCounter();
    const out = run(c, [0.3, 0.06, 0.05, 0.05, 0.06, 0.05, 0.05, 0.06]);
    expect(out.filter(Boolean)).toEqual(['single']);
  });
  it('two claps too far apart in time are two singles', () => {
    const c = new ClapCounter();
    run(c, [0.3, 0.06]);
    expect(run(c, [0.3, 0.3, 0.06], 1500).filter(Boolean)).toEqual(['single']);
  });
  it('a slow approach, or a pinch, is no clap', () => {
    const c = new ClapCounter();
    expect(run(c, [0.15, 0.12, 0.1, 0.07]).filter(Boolean)).toEqual([]);
    expect(run(new ClapCounter(), [0.3, 0.06], 0, true).filter(Boolean)).toEqual([]);
  });
});

/** A hand: wrist at the origin, the index finger along -z ending at `tip` m, the thumb tip at `thumb`. */
const hand = (tip: number, thumb: Vector3, wrist = new Vector3()): Vector3[] => [
  wrist.clone(),
  thumb.clone().add(wrist),
  new Vector3(0, 0, -0.09).add(wrist),
  new Vector3(0, 0, -tip).add(wrist),
];

describe('finger flick', () => {
  it('the thumb holding the finger back, then the finger snapping out, is a flick along the finger', () => {
    const f = new FlickDetector();
    const out = [];
    // held: tip curled in at 12 cm, the thumb on it
    for (let i = 0; i < 6; i++) out.push(f.feed(i * 14, hand(0.12, new Vector3(0, 0, -0.115))));
    // let go: the tip shoots out to 17 cm in two frames
    out.push(f.feed(6 * 14, hand(0.15, new Vector3(0.03, 0, -0.08))));
    out.push(f.feed(7 * 14, hand(0.175, new Vector3(0.03, 0, -0.08))));
    const flick = out.find(Boolean);
    expect(flick).toBeTruthy();
    expect(flick!.dir.z).toBeLessThan(-0.99);
  });
  it('letting go of a pinch slowly is no flick', () => {
    const f = new FlickDetector();
    const out = [];
    for (let i = 0; i < 6; i++) out.push(f.feed(i * 14, hand(0.12, new Vector3(0, 0, -0.115))));
    for (let i = 0; i < 20; i++) out.push(f.feed((6 + i) * 14, hand(0.12 + i * 0.0025, new Vector3(0.03, 0, -0.08))));
    expect(out.filter(Boolean)).toEqual([]);
  });
  it('swinging the whole hand is no flick', () => {
    const f = new FlickDetector();
    const out = [];
    for (let i = 0; i < 6; i++) out.push(f.feed(i * 14, hand(0.12, new Vector3(0, 0, -0.115))));
    for (let i = 0; i < 4; i++) out.push(f.feed((6 + i) * 14, hand(0.12 + i * 0.02, new Vector3(0.03, 0, -0.08), new Vector3(0, 0, -i * 0.05))));
    expect(out.filter(Boolean)).toEqual([]);
  });
});

describe('waking up and blowing away', () => {
  it('what is in front lights up before what is to the side, and nearer before further', () => {
    expect(revealAt(1, 0)).toBeLessThan(revealAt(1, 90));
    expect(revealAt(0.8, 0)).toBeLessThan(revealAt(2, 0));
    expect(revealAt(50, 180)).toBeLessThan(1.8);
  });
  it('a blown point slows down and does not fly off forever', () => {
    const p0 = new Vector3();
    const v = new Vector3(2, 0, 0);
    const a = driftAt(p0, v, 0.2, new Vector3()).x;
    const b = driftAt(p0, v, 1, new Vector3()).x;
    const c = driftAt(p0, v, 10, new Vector3()).x;
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeLessThan(1);
  });
});
