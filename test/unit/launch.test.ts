import { beforeEach, describe, expect, it, vi } from 'vitest';
import { handoffBuild, hasHandoff, lastMode, leaveHandoff, rememberMode, takeHandoff, windowKind } from '../../src/app/launch';
import { KEYS } from '../../src/storage/local';

beforeEach(() => {
  const m = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  });
});

describe('which window this is', () => {
  it('is a browser tab unless it is the installed store app', () => {
    expect(windowKind({ digitalGoods: false, standalone: false, search: '' })).toBe('browser');
    expect(windowKind({ digitalGoods: false, standalone: true, search: '?xr=1' })).toBe('browser'); // an installed PWA
    expect(windowKind({ digitalGoods: true, standalone: true, search: '' })).toBe('app');
    expect(windowKind({ digitalGoods: true, standalone: true, search: '?xr=1' })).toBe('headset');
  });
});

describe('the headset mode', () => {
  it('goes back into the mode used last, if it is available', () => {
    expect(lastMode({ ar: true })).toBe('vr');
    rememberMode('ar');
    expect(lastMode({ ar: true })).toBe('ar');
    expect(lastMode({ ar: false })).toBe('vr');
  });
});

describe('the handoff between the windows', () => {
  it('is taken once', () => {
    leaveHandoff({ open: 'Sleep.md', at: 5 });
    expect(hasHandoff()).toBe(true);
    expect(takeHandoff()).toEqual({ open: 'Sleep.md', at: 5 });
    expect(hasHandoff()).toBe(false);
    expect(takeHandoff()).toBeNull();
  });

  it('says which build left it, without taking it', () => {
    leaveHandoff({ open: null, at: 1, build: 'https://x/assets/index-new.js' });
    expect(handoffBuild()).toBe('https://x/assets/index-new.js');
    expect(hasHandoff()).toBe(true);
    expect(takeHandoff()).toEqual({ open: null, at: 1, build: 'https://x/assets/index-new.js' });
    leaveHandoff({ open: null, at: 1 });
    expect(handoffBuild()).toBeNull();
  });

  it('carries the note to show (or none)', () => {
    leaveHandoff({ open: null, at: 1 });
    expect(takeHandoff()).toEqual({ open: null, at: 1 });
  });

  it('survives something unreadable left behind', () => {
    localStorage.setItem(KEYS.handoff, '{oops');
    expect(takeHandoff()).toBeNull();
    expect(hasHandoff()).toBe(false);
  });
});
