import { describe, expect, it } from 'vitest';
import { cleanLater, laterKey, readLater, removeLater, toggleLater } from '../../src/app/later';
import type { Library } from '../../src/app/library';

function fakeLibrary(): Library {
  const state = new Map<string, unknown>();
  return {
    getState: async (k: string) => state.get(k),
    setState: async (k: string, v: unknown) => void state.set(k, v),
  } as unknown as Library;
}

describe('write later (marked in the headset, written in 2D)', () => {
  it('marks a note, and the same mark again takes it away', async () => {
    const lib = fakeLibrary();
    expect(await toggleLater(lib, { path: 'Sleep.md', title: 'Sleep' })).toBe(true);
    expect((await readLater(lib)).map(laterKey)).toEqual(['Sleep.md']);
    expect(await toggleLater(lib, { path: 'Sleep.md', title: 'Sleep' })).toBe(false);
    expect(await readLater(lib)).toEqual([]);
  });

  it('keeps a note not written yet by its name, with its first draft', async () => {
    const lib = fakeLibrary();
    await toggleLater(lib, { title: 'Walking clears the head', body: 'A short walk.' });
    const [item] = await readLater(lib);
    expect(laterKey(item!)).toBe('new:Walking clears the head');
    expect(item!.body).toBe('A short walk.');
    await removeLater(lib, 'new:Walking clears the head');
    expect(await readLater(lib)).toEqual([]);
  });

  it('ignores anything unreadable and keeps one mark per note', () => {
    expect(cleanLater('oops')).toEqual([]);
    expect(cleanLater([{ title: '' }, null, { path: 'A.md', title: 'A', at: 1 }, { path: 'A.md', title: 'A', at: 2 }])).toEqual([
      { path: 'A.md', title: 'A', at: 1 },
    ]);
  });
});
