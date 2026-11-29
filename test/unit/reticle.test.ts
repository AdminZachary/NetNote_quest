import { describe, expect, it } from 'vitest';
import { buildGlobe } from '../../src/xr/graph/reticle';

describe('the golden globe round the selected note', () => {
  it('is the same every time and has strokes, sparks and rays', () => {
    const a = buildGlobe();
    const b = buildGlobe();
    expect(a.pos.length).toBe(b.pos.length);
    expect(a.pos[123]).toBe(b.pos[123]);
    const kinds = new Set(a.kind);
    expect([...kinds].sort()).toEqual([0, 1, 2]);
    expect(a.pos.length / 3).toBeLessThan(9000);
    expect(a.lines.length / 3).toBe(a.lineReveal.length);
  });
  it('sits on a shell of radius about 1, with gaps in its strokes', () => {
    const g = buildGlobe();
    let far = 0;
    for (let i = 0; i < g.pos.length; i += 3) far = Math.max(far, Math.hypot(g.pos[i]!, g.pos[i + 1]!, g.pos[i + 2]!));
    expect(far).toBeLessThan(1.2);
    expect(far).toBeGreaterThan(0.95);
    for (const r of g.reveal) expect(r >= 0 && r <= 1).toBe(true);
  });
});
