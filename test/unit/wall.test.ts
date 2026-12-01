import { describe, expect, it } from 'vitest';
import { sanitizeSavedWall, sanitizeSavedWalls, WALL_AZ, WALL_H, WALL_R, WALL_SCALE, WallGeometry, type WallSpot } from '../../src/xr/wall/wall-geometry';
import { HANDLE_SPOT, moveWall } from '../../src/xr/wall/wall-handle';

const geo = new WallGeometry(0.7, 0.875);
const O = { x: 0, y: 1.6, z: 0 };

describe('WallGeometry', () => {
  it('pose and locate are inverse', () => {
    for (const yaw of [0, 0.7, -2]) {
      const s = { az: -60, h: 0.1 };
      const p = geo.pose(O, yaw, s);
      const back = geo.locate(O, yaw, p);
      expect(back.az).toBeCloseTo(-60);
      expect(back.h).toBeCloseTo(0.1);
      expect(back.r).toBeCloseTo(WALL_R);
      expect(p.scale).toBe(WALL_SCALE);
    }
  });

  it('negative azimuth is on your left when facing -Z', () => {
    const p = geo.pose(O, 0, { az: -90, h: 0 });
    expect(p.x).toBeCloseTo(-WALL_R);
    expect(p.z).toBeCloseTo(0);
  });

  it('zooming pulls a card towards you at reading size', () => {
    const far = geo.pose(O, 0, { az: -40, h: 0 }, 0);
    const near = geo.pose(O, 0, { az: -40, h: 0 }, 1);
    expect(Math.hypot(near.x, near.z)).toBeLessThan(Math.hypot(far.x, far.z));
    expect(near.scale).toBeGreaterThan(0.9);
  });

  it('only points near the wall are in its zone', () => {
    expect(geo.inZone({ az: -60, h: 0, r: 1.3 })).toBe(true);
    expect(geo.inZone({ az: 20, h: 0, r: 1.3 })).toBe(false); // on the right, the reading shelf
    expect(geo.inZone({ az: -60, h: 0, r: 0.3 })).toBe(false); // right next to your face
    expect(geo.inZone({ az: -60, h: 1.2, r: 1.3 })).toBe(false); // far above
  });

  it('clamps spots to the wall', () => {
    expect(geo.clamp({ az: 10, h: 5 })).toEqual({ az: WALL_AZ[1], h: WALL_H[1] });
  });

  it('automatic slots never overlap and never group by accident', () => {
    const spots: WallSpot[] = [];
    for (let i = 0; i < 10; i++) {
      const s = geo.nextFree(spots);
      expect(s).not.toBeNull();
      expect(geo.overlaps(s!, spots)).toBe(false);
      spots.push(s!);
    }
    expect(geo.groups(spots, (s) => s)).toEqual([]);
  });

  it('a card dropped onto another is tucked right next to it, forming a group', () => {
    const a = { az: -60, h: 0 };
    const s = geo.settle({ az: -61, h: 0.02 }, [a]);
    expect(geo.overlaps(s, [a])).toBe(false);
    const groups = geo.groups([a, s], (x) => x);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toHaveLength(2);
  });

  it('besideGroup returns a free spot touching the group', () => {
    const g = [
      { az: -60, h: 0 },
      { az: -60 + 16.8, h: 0 },
    ];
    expect(geo.groups(g, (x) => x)).toHaveLength(1);
    const s = geo.besideGroup(g, g)!;
    expect(geo.overlaps(s, g)).toBe(false);
    expect(geo.groups([...g, s], (x) => x)[0]).toHaveLength(3);
  });

  it('bounds cover every card of the group', () => {
    const b = geo.bounds([
      { az: -60, h: 0 },
      { az: -40, h: -0.3 },
    ]);
    expect(b.a0).toBeLessThan(-60);
    expect(b.a1).toBeGreaterThan(-40);
    expect(b.h0).toBeLessThan(-0.3 - geo.ch / 2 + 1e-9);
    expect(b.h1).toBeGreaterThan(geo.ch / 2 - 1e-9);
  });
});

describe('sanitizeSavedWall', () => {
  it('keeps valid, unique cards only', () => {
    expect(
      sanitizeSavedWall([
        { path: 'a.md', az: -40, h: 0 },
        { path: 'a.md', az: -60, h: 0 },
        { path: 'b.md', az: 'x', h: 0 },
        null,
        { path: 'c.md', az: -80, h: NaN },
        { path: 'd.md', az: -90, h: 0.1 },
      ]),
    ).toEqual([
      { path: 'a.md', az: -40, h: 0 },
      { path: 'd.md', az: -90, h: 0.1 },
    ]);
    expect(sanitizeSavedWall('nope')).toEqual([]);
  });
});

describe('sanitizeSavedWalls', () => {
  it('keeps valid walls and the open one', () => {
    const w = sanitizeSavedWalls({
      active: 'b',
      walls: [
        { id: 'a', name: 'A', cards: [{ path: 'x.md', az: -40, h: 0 }] },
        { id: 'b', name: 'B', cards: 'bad' },
      ],
    });
    expect(w?.active).toBe('b');
    expect(w?.walls.map((x) => x.cards.length)).toEqual([1, 0]);
  });
  it('drops duplicates and falls back to the first wall', () => {
    const w = sanitizeSavedWalls({ active: 'zz', walls: [{ id: 'a', name: 'A', cards: [] }, { id: 'a', name: 'again', cards: [] }, null] });
    expect(w?.walls.length).toBe(1);
    expect(w?.active).toBe('a');
  });
  it('returns null for an older single wall (an array) or nothing', () => {
    expect(sanitizeSavedWalls([{ path: 'x.md', az: -40, h: 0 }])).toBeNull();
    expect(sanitizeSavedWalls(undefined)).toBeNull();
  });
});

describe('the handle under the wall', () => {
  const geo = new WallGeometry(0.7, 0.875);
  const eye = { x: 0, y: 1.6, z: 0 };
  const handleAt = (origin: { x: number; y: number; z: number }, yaw: number) => geo.pose(origin, yaw, HANDLE_SPOT);
  it('hangs under the middle of the wall, below its lowest cards', () => {
    expect(HANDLE_SPOT.az).toBeLessThan(WALL_AZ[1]);
    expect(HANDLE_SPOT.az).toBeGreaterThan(WALL_AZ[0]);
    expect(HANDLE_SPOT.h).toBeLessThan(WALL_H[0]);
  });
  it('left where it was, the wall stays put', () => {
    const from = handleAt(eye, 0.3);
    const m = moveWall(geo, 0.3, from, from, eye);
    expect(m.yaw).toBeCloseTo(0.3);
    expect(m.origin.x).toBeCloseTo(eye.x);
    expect(m.origin.y).toBeCloseTo(eye.y);
    expect(m.origin.z).toBeCloseTo(eye.z);
  });
  it('swung around you, the wall turns around you', () => {
    const from = handleAt(eye, 0);
    const to = handleAt(eye, 0.5);
    const m = moveWall(geo, 0, from, to, eye);
    expect(m.yaw).toBeCloseTo(0.5);
    expect(m.origin.x).toBeCloseTo(eye.x);
    expect(m.origin.z).toBeCloseTo(eye.z);
  });
  it('pulled nearer and raised, the wall comes nearer and rises', () => {
    const from = handleAt(eye, 0);
    const to = { x: from.x * 0.7, y: from.y + 0.2, z: from.z * 0.7 };
    const m = moveWall(geo, 0, from, to, eye);
    expect(m.yaw).toBeCloseTo(0);
    const after = handleAt(m.origin, m.yaw);
    expect(Math.hypot(after.x - eye.x, after.z - eye.z)).toBeLessThan(Math.hypot(from.x - eye.x, from.z - eye.z));
    expect(after.y).toBeCloseTo(from.y + 0.2);
  });
});
