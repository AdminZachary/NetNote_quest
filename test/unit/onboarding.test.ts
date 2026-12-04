import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setLocale } from '../../src/app/i18n';
import { KEYS } from '../../src/storage/local';
import { Onboarding, TIP_GAP_MS, TIP_MS } from '../../src/xr/guide/onboarding';

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    clear: () => m.clear(),
    key: () => null,
    get length() {
      return m.size;
    },
  };
}

function setup(opts: { asleep?: boolean } = {}) {
  let now = 1000;
  const state = { immersive: true, asleep: opts.asleep ?? false, writing: false, toasting: false };
  const shown: { text: string; step?: string; gesture?: string }[] = [];
  const g = new Onboarding(
    { immersive: () => state.immersive, asleep: () => state.asleep, writing: () => state.writing, toasting: () => state.toasting },
    (text, step, gesture) => shown.push({ text, step, gesture }),
    () => now,
  );
  return { g, state, shown, last: () => shown[shown.length - 1]!, tick: (ms: number) => (now += ms) };
}

const finishTour = (g: Onboarding): void => {
  for (const k of ['clap', 'read', 'close', 'move', 'connect', 'menu'] as const) g.done(k);
};

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage());
  setLocale('en');
});

describe('the headset guide', () => {
  it('asks you to clap first while asleep, then walks the steps in order', () => {
    const { g, state, last } = setup({ asleep: true });
    g.start();
    expect(last().gesture).toBe('clap');
    expect(last().step).toBe('');
    state.asleep = false;
    g.done('clap');
    expect(last()).toMatchObject({ step: '2/6', gesture: 'pinch' });
    g.done('read');
    expect(last()).toMatchObject({ step: '3/6', gesture: 'flick' });
  });

  it('skips a step you already did early', () => {
    const { g, last } = setup();
    g.start();
    g.done('move');
    g.done('clap');
    g.done('read');
    g.done('close');
    expect(last()).toMatchObject({ step: '5/6', gesture: 'drag' });
  });

  it('says "that is everything" when done, then goes quiet, and remembers it', () => {
    const { g, last, tick } = setup();
    g.start();
    finishTour(g);
    expect(g.complete).toBe(true);
    expect(last().text).toMatch(/everything/i);
    tick(6000);
    g.update();
    expect(last().text).toBe('');
    expect(localStorage.getItem(KEYS.xrTour)).toBe('1');
    const again = setup();
    again.g.start();
    expect(again.g.complete).toBe(true);
  });

  it('waits for a toast before showing the next step', () => {
    const { g, state, shown } = setup();
    g.start();
    const n = shown.length;
    state.toasting = true;
    g.done('clap');
    expect(shown.length).toBe(n);
  });
});

describe('one-time tips', () => {
  it('waits for the guide, then shows each tip once, never two close together', () => {
    const { g, last, tick } = setup();
    g.start();
    expect(g.offer('flick')).toBe(false); // the guide is not done
    finishTour(g);
    tick(6000);
    expect(g.offer('flick')).toBe(true);
    expect(last()).toMatchObject({ gesture: 'flick' });
    expect(g.offer('lumen')).toBe(false); // one is up
    tick(TIP_MS + 1);
    g.update();
    expect(g.tip).toBeNull();
    expect(g.offer('lumen')).toBe(false); // too soon after the last
    tick(TIP_GAP_MS);
    expect(g.offer('lumen')).toBe(true);
    tick(TIP_GAP_MS + TIP_MS);
    g.update();
    expect(g.offer('flick')).toBe(false); // already shown
    expect(JSON.parse(localStorage.getItem(KEYS.xrTips)!)).toEqual(['flick', 'lumen']);
  });

  it('never shows a tip while writing, asleep or outside the headset', () => {
    const { g, state, tick } = setup();
    g.start();
    finishTour(g);
    tick(6000);
    state.writing = true;
    expect(g.offer('wall')).toBe(false);
    state.writing = false;
    state.asleep = true;
    expect(g.offer('wall')).toBe(false);
    state.asleep = false;
    state.immersive = false;
    expect(g.offer('wall')).toBe(false);
  });

  it('drops a tip you just used, and can let a follow-on tip come straight away', () => {
    const { g, last, tick } = setup();
    g.start();
    finishTour(g);
    tick(6000);
    g.offer('stack');
    g.known('stack');
    expect(g.tip).toBeNull();
    expect(last().text).toBe('');
    g.allowNextTip();
    expect(g.offer('throw')).toBe(true);
  });
});
