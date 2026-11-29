import { describe, expect, it } from 'vitest';
import { Mesh, PlaneGeometry, MeshBasicMaterial, Vector3 } from '@iwsdk/core';
import { ARRIVE_SECONDS, LEAVE_SECONDS, arrival, Materializer, streamPoint } from '../../src/xr/motion/materialize';
import { nebulaAt, valueNoise3 } from '../../src/xr/room/nebula';
import { GlassSlab, GLASS_DEPTH } from '../../src/xr/ui/glass';

describe('card arrival', () => {
  it('starts as an outline, fills in from the top, then shows the text', () => {
    const start = arrival(0);
    expect(start.fill).toBe(0);
    expect(start.text).toBe(0);
    const early = arrival(ARRIVE_SECONDS * 0.3);
    expect(early.outline).toBeCloseTo(1, 5);
    expect(early.text).toBe(0);
    const mid = arrival(ARRIVE_SECONDS * 0.6);
    expect(mid.fill).toBeGreaterThan(early.fill);
    expect(mid.text).toBeGreaterThan(0);
    expect(arrival(ARRIVE_SECONDS)).toEqual({ outline: 0, fill: 1, text: 1, threads: 0 });
  });

  it('never runs backwards', () => {
    let last = arrival(0);
    for (let t = 0.01; t <= ARRIVE_SECONDS; t += 0.01) {
      const a = arrival(t);
      expect(a.fill).toBeGreaterThanOrEqual(last.fill);
      expect(a.text).toBeGreaterThanOrEqual(last.text);
      last = a;
    }
  });

  it('a leaving point ends exactly in its star, lifted on the way', () => {
    const a = new Vector3(0, 1, -1);
    const b = new Vector3(1, 1, -3);
    expect(streamPoint(a, b, 0.1, 0, new Vector3()).distanceTo(a)).toBeLessThan(1e-9);
    expect(streamPoint(a, b, 0.1, 1, new Vector3()).distanceTo(b)).toBeLessThan(1e-9);
    expect(streamPoint(a, b, 0.1, 0.5, new Vector3()).y).toBeGreaterThan(1.05);
  });

  it('tracks arrivals and cleans up after leaving', () => {
    const m = new Materializer();
    const card = new Mesh(new PlaneGeometry(0.7, 0.875), new MeshBasicMaterial());
    let now = 1000;
    const real = Materializer.now;
    Materializer.now = () => now;
    try {
      m.arrive(card, () => new Vector3(0, 1, -2), '#5ee7ff');
      expect(m.arrivalAge(card)).toBe(0);
      now += 100;
      m.update();
      expect(m.arrivalAge(card)).toBeCloseTo(0.1, 5);
      now += ARRIVE_SECONDS * 1000;
      m.update();
      expect(m.arrivalAge(card)).toBe(Infinity);
      m.leave(card, 0.7, 0.875, new Vector3(0, 1, -2), '#5ee7ff');
      expect(m.busy).toBe(true);
      now += LEAVE_SECONDS * 1000 + 1;
      m.update();
      expect(m.busy).toBe(false);
      expect(m.group.children.length).toBe(0);
    } finally {
      Materializer.now = real;
    }
  });
});

describe('glass', () => {
  it('sits behind the text and never takes a ray', () => {
    const g = new GlassSlab(0.7, 0.9, 0.03);
    expect(g.mesh.position.z).toBeCloseTo(-GLASS_DEPTH);
    const hits: unknown[] = [];
    g.mesh.raycast({} as never, hits as never);
    expect(hits.length).toBe(0);
  });

  it('eases its focus glow instead of snapping', () => {
    const g = new GlassSlab(0.7, 0.9, 0.03);
    g.focus = 1;
    g.tick(1 / 72);
    expect(g.focusValue).toBeGreaterThan(0.5);
    expect(g.focusValue).toBeLessThan(1);
    g.tick(1 / 72, true);
    expect(g.focusValue).toBe(1);
  });
});

describe('sky', () => {
  it('noise is smooth and in range', () => {
    for (let i = 0; i < 200; i++) {
      const v = valueNoise3(i * 0.37, i * 0.11, -i * 0.23);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(Math.abs(valueNoise3(1.5, 2.5, 3.5) - valueNoise3(1.501, 2.5, 3.5))).toBeLessThan(0.01);
  });

  it('the nebula stays a dim glow, so threads always read over it', () => {
    let max = 0;
    for (let i = 0; i < 2000; i++) {
      const y = Math.random() * 2 - 1;
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(1 - y * y);
      for (const c of nebulaAt(Math.cos(a) * r, y, Math.sin(a) * r)) max = Math.max(max, c);
    }
    expect(max).toBeGreaterThan(0.01);
    expect(max).toBeLessThan(0.35);
  });
});
