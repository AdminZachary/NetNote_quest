import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from '@iwsdk/core';
import { Decks, easeOutQuint, flipPath, pileStackSlot, onTopOf, openSnap, SNAP_GAP, snapTo, spreadSlot, stackSlot, toLocal } from '../../src/xr/cards/stack';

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
  it('bring to front: glides straight to the front slot, a little in front of the deck, never rising over it', () => {
    const from = stackSlot(other, 2, H).p;
    const fromL = toLocal(other, from);
    for (const e of [0.1, 0.3, 0.5, 0.7, 0.9]) {
      const l = toLocal(other, flipPath(from, other.p, other, H, e));
      // never higher than where it started (no lift) and never lower than the front slot
      expect(l.y).toBeLessThanOrEqual(fromL.y + 1e-9);
      expect(l.y).toBeGreaterThanOrEqual(-1e-9);
    }
    // in front of the card it replaces by the middle of the move
    expect(toLocal(other, flipPath(from, other.p, other, H, 0.5)).z).toBeGreaterThan(0.01);
    expect(flipPath(from, other.p, other, H, 1).distanceTo(other.p)).toBeCloseTo(0);
    // the ease settles softly: most of the way early, no overshoot
    expect(easeOutQuint(0.3)).toBeGreaterThan(0.8);
    for (let t = 0; t <= 1; t += 0.05) expect(easeOutQuint(t)).toBeLessThanOrEqual(1);
  });
  it('a pile on the wall: stacked like a deck (top card clear and in front), spread into a row when opened', () => {
    const cw = 0.35;
    const ch = 0.44;
    const r = 1.3;
    const n = 4;
    const st = Array.from({ length: n }, (_, i) => pileStackSlot(i, ch));
    for (let i = 1; i < n; i++) {
      // each card behind: its top higher than the one in front of it (the title shows), nearer the wall, smaller, dimmer
      expect(st[i]!.dh + (st[i]!.scale * ch) / 2).toBeGreaterThan(st[i - 1]!.dh + (st[i - 1]!.scale * ch) / 2 + 0.03);
      expect(st[i]!.dr).toBeLessThan(st[i - 1]!.dr);
      expect(st[i]!.dr).toBeGreaterThanOrEqual(0);
      expect(st[i]!.scale).toBeLessThan(st[i - 1]!.scale);
      expect(st[i]!.dim).toBeLessThan(1);
    }
    expect(st[0]).toMatchObject({ daz: 0, dh: 0, roll: 0, scale: 1, dim: 1 });
    // opened: a row without overlaps, off the wall, same order
    const row = Array.from({ length: n }, (_, i) => spreadSlot(i, n, cw, r));
    for (let i = 1; i < n; i++) expect((((row[i - 1]!.daz - row[i]!.daz) * Math.PI) / 180) * r).toBeGreaterThan(cw);
    expect(row.every((s) => s.dr > 0.05 && s.roll === 0)).toBe(true);
    // dropped on top of a card hanging there, or beside it
    expect(onTopOf({ az: -60, h: 0 }, { az: -61, h: 0.05 }, cw, ch, r)).toBe(true);
    expect(onTopOf({ az: -60, h: 0 }, { az: -80, h: 0 }, cw, ch, r)).toBe(false);
  });
  it('cards that touch at all snap: a corner overlapping goes edge to edge the shorter way', () => {
    // overlapping its top-right corner, mostly to the right: pushed out to the right edge
    const s1 = snapTo(at(W * 0.72, H * 0.7, 0.02), W, H, other, W, H);
    expect(s1?.kind).toBe('right');
    const l1 = toLocal(other, s1!.pose.p);
    expect(l1.x).toBeCloseTo(W + SNAP_GAP);
    expect(Math.abs(l1.y)).toBeLessThan(H); // still sharing part of the edge
    // half over its top edge: above it
    const s2 = snapTo(at(W * 0.4, H * 0.6, 0.02), W, H, other, W, H);
    expect(s2?.kind).toBe('above');
    // just touching corner to corner, a little apart: still drawn in
    expect(snapTo(at(W + 0.03, H + 0.03, 0), W, H, other, W, H)).not.toBeNull();
    // clearly apart: nothing
    expect(snapTo(at(W * 2, H * 2, 0), W, H, other, W, H)).toBeNull();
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

describe('openSnap', () => {
  const other = { p: new Vector3(0, 1.4, -1), q: new Quaternion() };
  it('puts a card opened right over another beside it, never into a deck', () => {
    const s = openSnap(new Vector3(0.02, 1.41, -0.98), 0.7, 0.875, other, 0.7, 0.875);
    expect(s?.kind).toBe('right');
    expect(s!.pose.p.x).toBeCloseTo(0.7 + 0.014, 5);
    expect(s!.pose.p.y).toBeCloseTo(1.4, 5);
  });
  it('goes to the side it leans to', () => {
    expect(openSnap(new Vector3(-0.05, 1.4, -1), 0.7, 0.875, other, 0.7, 0.875)?.kind).toBe('left');
  });
  it('draws a card touching an edge to that edge', () => {
    const s = openSnap(new Vector3(0.74, 1.45, -1), 0.7, 0.875, other, 0.7, 0.875);
    expect(s?.kind).toBe('right');
    expect(s!.pose.p.y).toBeCloseTo(1.4, 5);
  });
  it('leaves a card that touches nothing where it is', () => {
    expect(openSnap(new Vector3(2, 1.4, -1), 0.7, 0.875, other, 0.7, 0.875)).toBeNull();
  });
});
