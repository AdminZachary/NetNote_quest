import { Object3D } from '@iwsdk/core';
import { describe, expect, it } from 'vitest';
import { RoomManipulator, twoHandDelta } from '../../src/xr/interaction/manipulate';

describe('twoHandDelta', () => {
  it('pulling hands apart doubles the scale', () => {
    const d = twoHandDelta({ x: -0.1, y: 1, z: -0.5 }, { x: 0.1, y: 1, z: -0.5 }, { x: -0.2, y: 1, z: -0.5 }, { x: 0.2, y: 1, z: -0.5 });
    expect(d.scale).toBeCloseTo(2);
    expect(d.yaw).toBeCloseTo(0);
  });
  it('turning hands around each other gives a yaw', () => {
    const d = twoHandDelta({ x: -0.1, y: 1, z: 0 }, { x: 0.1, y: 1, z: 0 }, { x: 0, y: 1, z: 0.1 }, { x: 0, y: 1, z: -0.1 });
    expect(Math.abs(d.yaw)).toBeCloseTo(Math.PI / 2);
  });
});

describe('RoomManipulator', () => {
  it('one hand translates the target 1:1', () => {
    const o = new Object3D();
    const m = new RoomManipulator(o);
    m.begin(1, { x: 0, y: 1, z: 0 });
    m.move(1, { x: 0.2, y: 1.1, z: 0 }, 16);
    m.end(1);
    expect(o.position.x).toBeCloseTo(0.2);
    expect(o.position.y).toBeCloseTo(0.1);
  });
  it('two hands zoom about the midpoint, clamped', () => {
    const o = new Object3D();
    o.scale.setScalar(0.01);
    o.position.set(0, 1, -1);
    const m = new RoomManipulator(o);
    const events: string[] = [];
    m.onManipulate = (k) => events.push(k);
    m.begin(1, { x: -0.1, y: 1, z: -1 });
    m.begin(2, { x: 0.1, y: 1, z: -1 });
    m.move(2, { x: 0.3, y: 1, z: -1 });
    // distance 0.2 -> 0.4: scale doubles; midpoint moved from 0 to 0.1
    expect(o.scale.x).toBeCloseTo(0.02);
    expect(o.position.x).toBeCloseTo(0.1);
    expect(events).toEqual(['zoom']);
    m.move(2, { x: 100, y: 1, z: -1 });
    expect(o.scale.x).toBeLessThanOrEqual(m.maxScale);
  });
  it('keeps momentum after a flick and stops', () => {
    const o = new Object3D();
    const m = new RoomManipulator(o);
    m.begin(1, { x: 0, y: 0, z: 0 });
    m.move(1, { x: 0.05, y: 0, z: 0 }, performance.now());
    m.end(1);
    const x0 = o.position.x;
    for (let i = 0; i < 60; i++) m.update(1 / 60);
    expect(o.position.x).toBeGreaterThan(x0);
    const x1 = o.position.x;
    for (let i = 0; i < 120; i++) m.update(1 / 60);
    expect(o.position.x - x1).toBeLessThan(0.01);
  });
});

describe('spin after a push', () => {
  const turn = (fast: boolean): { o: Object3D; m: RoomManipulator; yaw0: number } => {
    const o = new Object3D();
    o.scale.setScalar(0.01);
    o.position.set(0, 1, -1);
    const m = new RoomManipulator(o);
    m.begin(1, { x: -0.1, y: 1, z: -1 });
    m.begin(2, { x: 0.1, y: 1, z: -1 });
    const t0 = performance.now() - 50;
    // hands turn about each other: 0.1 rad per step, every 16 ms (fast) or 200 ms (slow)
    const step = fast ? 16 : 200;
    for (let i = 1; i <= 3; i++) {
      const a = 0.1 * i;
      const now = fast ? t0 + i * step : t0 - (3 - i) * step;
      m.move(1, { x: -0.1 * Math.cos(a), y: 1, z: -1 + 0.1 * Math.sin(a) }, now);
      m.move(2, { x: 0.1 * Math.cos(a), y: 1, z: -1 - 0.1 * Math.sin(a) }, now);
    }
    const yaw0 = o.rotation.y;
    m.end(2);
    m.end(1);
    return { o, m, yaw0 };
  };
  it('a quick turn keeps spinning, slows down and stops', () => {
    const { o, m, yaw0 } = turn(true);
    expect(m.spinning).toBe(true);
    m.update(0.1);
    const moved = Math.abs(o.rotation.y - yaw0);
    expect(moved).toBeGreaterThan(0.05);
    for (let i = 0; i < 100; i++) m.update(0.05);
    expect(m.spinning).toBe(false);
  });
  it('a slow, careful turn stops where you left it', () => {
    const { m } = turn(false);
    expect(m.spinning).toBe(false);
  });
  it('taking hold again stops the spin', () => {
    const { m } = turn(true);
    m.begin(3, { x: 0, y: 1, z: -1 });
    expect(m.spinning).toBe(false);
  });
});
