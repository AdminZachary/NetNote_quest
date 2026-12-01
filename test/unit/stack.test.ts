import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from '@iwsdk/core';
import { Decks, flipPath, SNAP_GAP, snapTo, stackSlot, toLocal } from '../../src/xr/cards/stack';

const W = 0.7;
const H = 0.875;
// a card 1 m in front of you (it faces +z, towards you), turned a little
const other = { p: new Vector3(0, 1.4, -1), q: new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.3) };
const at = (x: number, y: number, z = 0) => new Vector3(x, y, z).applyQuaternion(other.q).add(other.p);

describe('snapping cards together', () => {
  it('a card let go right over another goes on top of it', () => {
    expect(snapTo(at(0.05, -0.04, 0.05), W, H, other, W, H)?.kind).toBe('stack');
  });
  it('an edge near an edge snaps edge to edge, level and in the same plane', () => {
    const s = snapTo(at(W + 0.05, 0.03, 0.1), W, H, other, W, H)!;
    expect(s.kind).toBe('right');
    const l = toLocal(other, s.pose.p);
    expect(l.x).toBeCloseTo(W + SNAP_GAP);
    expect(l.y).toBeCloseTo(0);
    expect(l.z).toBeCloseTo(0);
    expect(s.pose.q.angleTo(other.q)).toBeCloseTo(0);
    expect(snapTo(at(-W - 0.02, 0, 0), W, H, other, W, H)?.kind).toBe('left');
    expect(snapTo(at(0, -H - 0.04, 0), W, H, other, W, H)?.kind).toBe('below');
  });
  it('overlapping a little still snaps beside it', () => {
    expect(snapTo(at(W - 0.15, 0, 0), W, H, other, W, H)?.kind).toBe('right');
  });
  it('far away, or far out of its plane, nothing happens', () => {
    expect(snapTo(at(W + 0.3, 0, 0), W, H, other, W, H)).toBeNull();
    expect(snapTo(at(0, 0, 0.5), W, H, other, W, H)).toBeNull();
    expect(snapTo(at(W + 0.02, H, 0), W, H, other, W, H)).toBeNull(); // corner to corner
  });
});

describe('a deck of cards', () => {
  it('each card behind steps back, up (its title strip shows) and smaller', () => {
    let lastTop = H / 2;
    for (let i = 1; i < 4; i++) {
      const s = stackSlot(other, i, H);
      const l = toLocal(other, s.p);
      const top = l.y + (s.scale * H) / 2;
      expect(top).toBeGreaterThan(lastTop + 0.03);
      expect(l.z).toBeLessThan(0);
      expect(s.scale).toBeLessThan(1);
      lastTop = top;
    }
    expect(stackSlot(other, 0, H).p.distanceTo(other.p)).toBeCloseTo(0);
  });
  it('bring to front: drawn up out of the deck and towards you, then into the front slot', () => {
    const from = stackSlot(other, 2, H).p;
    const mid = toLocal(other, flipPath(from, other.p, other, H, 0.5));
    expect(mid.y).toBeGreaterThan(toLocal(other, from).y + H * 0.4);
    expect(mid.z).toBeGreaterThan(0);
    expect(flipPath(from, other.p, other, H, 1).distanceTo(other.p)).toBeCloseTo(0);
  });
  it('keeps the order: put on top, bring one to the front, take one out', () => {
    const d = new Decks<string>();
    d.put('b', 'a', other);
    d.put('c', 'a', other);
    expect(d.of('a')!.cards).toEqual(['c', 'b', 'a']);
    expect(d.isBehind('a')).toBe(true);
    expect(d.front('a')).toBe(true);
    expect(d.of('a')!.cards).toEqual(['a', 'c', 'b']);
    d.remove('c');
    d.remove('b');
    expect(d.of('a')).toBeUndefined();
  });
});
