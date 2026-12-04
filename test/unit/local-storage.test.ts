import { afterEach, describe, expect, it, vi } from 'vitest';
import { KEYS, local } from '../../src/storage/local';

function fakeStorage(fail = false): Storage {
  const m = new Map<string, string>();
  const boom = (): never => {
    throw new Error('blocked');
  };
  return {
    getItem: (k: string) => (fail ? boom() : (m.get(k) ?? null)),
    setItem: (k: string, v: string) => (fail ? boom() : void m.set(k, v)),
    removeItem: (k: string) => (fail ? boom() : void m.delete(k)),
    clear: () => m.clear(),
    key: () => null,
    get length() {
      return m.size;
    },
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('local settings', () => {
  it('reads, writes and removes', () => {
    vi.stubGlobal('localStorage', fakeStorage());
    expect(local.get(KEYS.last)).toBeNull();
    local.set(KEYS.last, 'v1');
    expect(local.get(KEYS.last)).toBe('v1');
    local.remove(KEYS.last);
    expect(local.get(KEYS.last)).toBeNull();
  });

  it('round-trips JSON and falls back on bad JSON', () => {
    vi.stubGlobal('localStorage', fakeStorage());
    expect(local.getJSON(KEYS.xrTips, ['none'])).toEqual(['none']);
    local.setJSON(KEYS.xrTips, ['flick']);
    expect(local.getJSON(KEYS.xrTips, [])).toEqual(['flick']);
    local.set(KEYS.xrTips, '{not json');
    expect(local.getJSON(KEYS.xrTips, [])).toEqual([]);
  });

  it('never throws when storage is blocked', () => {
    vi.stubGlobal('localStorage', fakeStorage(true));
    expect(() => local.set(KEYS.prefs, 'x')).not.toThrow();
    expect(local.get(KEYS.prefs)).toBeNull();
    expect(() => local.remove(KEYS.prefs)).not.toThrow();
    expect(local.getJSON(KEYS.prefs, 7)).toBe(7);
  });

  it('keeps every key distinct and namespaced', () => {
    const v = Object.values(KEYS);
    expect(new Set(v).size).toBe(v.length);
    expect(v.every((k) => k.startsWith('netnote.'))).toBe(true);
  });
});
