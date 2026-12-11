import { describe, expect, it } from 'vitest';
import { TransientBridge, type SourceLike } from '../../src/xr/interaction/transient';

/** A session whose `inputSources` is a getter on its prototype, as on a real XRSession. */
class FakeSession extends EventTarget {
  list: SourceLike[] = [];
  get inputSources(): SourceLike[] {
    return this.list;
  }
}

const space = (name: string): { name: string } => ({ name });

function transient(handedness = 'right'): SourceLike {
  return { handedness, targetRayMode: 'transient-pointer', targetRaySpace: space('ray'), gripSpace: space('grip'), profiles: [] };
}

function hand(handedness: 'left' | 'right'): SourceLike {
  return { handedness, targetRayMode: 'tracked-pointer', targetRaySpace: space('hand-ray'), hand: {}, profiles: ['generic-hand'] };
}

function setup() {
  const session = new FakeSession();
  let frame = 0;
  const bridge = new TransientBridge(session, () => frame);
  const send = (type: string, props: Record<string, unknown>): void => {
    session.dispatchEvent(Object.assign(new Event(type), props));
  };
  return {
    session,
    bridge,
    /** the next XR frame: what IWSDK reads at its start */
    next: (): SourceLike[] => {
      frame++;
      return [...(session as unknown as { inputSources: SourceLike[] }).inputSources];
    },
    add: (s: SourceLike): void => {
      session.list.push(s);
      send('inputsourceschange', { added: [s], removed: [] });
    },
    remove: (s: SourceLike): void => {
      session.list = session.list.filter((x) => x !== s);
      send('inputsourceschange', { added: [], removed: [s] });
    },
    start: (s: SourceLike): void => send('selectstart', { inputSource: s }),
    end: (s: SourceLike): void => send('selectend', { inputSource: s }),
  };
}

const pressed = (list: SourceLike[]): boolean[] =>
  list.filter((s) => TransientBridge.isPinch(s)).map((s) => (s.gamepad as unknown as { buttons: readonly { pressed: boolean }[] }).buttons[0]!.pressed);

describe('look and pinch (transient-pointer) bridge', () => {
  it('leaves the session alone until a transient pointer shows up', () => {
    const t = setup();
    t.add(hand('left'));
    expect(Object.getOwnPropertyDescriptor(t.session, 'inputSources')).toBeUndefined();
    expect(t.bridge.seen).toBe(false);
    expect(t.next()).toHaveLength(1);
  });

  it('shows a pinch as a one-button pointer: found first, then pressed, released, gone', () => {
    const t = setup();
    const s = transient('right');
    t.add(s);
    t.start(s);
    const f0 = t.next();
    expect(f0).toHaveLength(1);
    expect(TransientBridge.isPinch(f0[0])).toBe(true);
    expect(f0[0]!.handedness).toBe('right');
    expect(f0[0]!.hand).toBeNull();
    expect(f0[0]!.targetRaySpace).toBe(s.targetRaySpace);
    expect(f0[0]!.gripSpace).toBe(s.gripSpace);
    expect(f0[0]!.profiles).toEqual(['generic-trigger']);
    expect(pressed(f0)).toEqual([false]); // the ray finds its target before the press
    expect(pressed(t.next())).toEqual([true]);
    expect(pressed(t.next())).toEqual([true]); // held
    t.end(s);
    t.remove(s); // the session drops it straight after selectend
    expect(pressed(t.next())).toEqual([false]); // the release is still shown
    expect(t.next()).toHaveLength(0);
    expect(t.bridge.seen).toBe(true);
  });

  it('never loses a pinch quicker than a frame', () => {
    const t = setup();
    const s = transient('left');
    t.add(s);
    t.start(s);
    t.end(s);
    t.remove(s);
    expect(pressed(t.next())).toEqual([false]);
    expect(pressed(t.next())).toEqual([true]);
    expect(pressed(t.next())).toEqual([false]);
    expect(t.next()).toHaveLength(0);
  });

  it('keeps one stand-in object per pinch (IWSDK keys its state on it)', () => {
    const t = setup();
    const s = transient();
    t.add(s);
    t.start(s);
    const a = t.next()[0];
    const b = t.next()[0];
    expect(a).toBe(b);
  });

  it('puts the stand-ins after the tracked hands, and gives a pinch without a side a free hand', () => {
    const t = setup();
    t.add(hand('left'));
    t.add(hand('right'));
    const a = transient('none');
    const b = transient('none');
    t.add(a);
    t.add(b);
    const list = t.next();
    expect(list.map((s) => s.targetRayMode)).toEqual(['tracked-pointer', 'tracked-pointer', 'transient-pointer', 'transient-pointer']);
    expect(list.slice(2).map((s) => s.handedness)).toEqual(['left', 'right']);
    expect(t.bridge.pinching('left') && t.bridge.pinching('right')).toBe(true);
  });

  it('a new pinch of the same hand replaces one that is only finishing', () => {
    const t = setup();
    const a = transient('right');
    t.add(a);
    t.start(a);
    t.next();
    t.next();
    t.end(a);
    t.remove(a);
    const b = transient('right');
    t.add(b);
    t.start(b);
    const list = t.next();
    expect(list).toHaveLength(1);
    expect((list[0] as unknown as { source: SourceLike }).source).toBe(b);
  });

  it('a source dropped while held is released', () => {
    const t = setup();
    const s = transient();
    t.add(s);
    t.start(s);
    t.next();
    expect(pressed(t.next())).toEqual([true]);
    t.remove(s);
    expect(pressed(t.next())).toEqual([false]);
    expect(t.next()).toHaveLength(0);
  });

  it('dispose gives the session its own list back', () => {
    const t = setup();
    const s = transient();
    t.add(s);
    expect(Object.getOwnPropertyDescriptor(t.session, 'inputSources')).toBeDefined();
    t.bridge.dispose();
    expect(Object.getOwnPropertyDescriptor(t.session, 'inputSources')).toBeUndefined();
    expect(t.next()).toEqual([s]);
  });
});
