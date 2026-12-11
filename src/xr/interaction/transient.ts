/**
 * Look and pinch: WebXR's "transient-pointer" input (Apple Vision Pro's default, and any headset that
 * selects where you look when you pinch) handed to the pointers IWSDK already drives.
 *
 * On Vision Pro, Safari reports no input at all until you pinch. A pinch adds an input source whose
 * target ray starts between your eyes and points where you were looking, then follows your hand; it
 * fires selectstart, and on release select / selectend, and the source is gone. With hand tracking
 * allowed, the two tracked hands come first in the list but never fire select themselves.
 *
 * IWSDK 1.0.1 drives a hand's pointer only from a source that has a gamepad or tracked hand joints, so
 * a transient pointer (neither) never clicks anything. This bridge shows IWSDK, and the rest of the
 * app, a stand-in for each pinch: the same target ray and grip, handedness left or right, and a
 * one-button gamepad whose button is held while the pinch is. So every star, card, bar and button
 * answers a look-and-pinch exactly as it answers a hand's pinch or a trigger on Quest.
 *
 * Two details make a pinch reliable:
 *  - the stand-in appears one frame before its button goes down (the ray first finds what you look
 *    at), and each frame shows at most one change of the button, so a pinch quicker than a frame
 *    still gives a press and a release;
 *  - after the session drops the source, the stand-in stays until its release has been shown, so
 *    the release (the click) is never lost.
 *
 * Nothing changes on a headset that has no transient pointer: the bridge only takes over the
 * session's list of inputs once it has seen one.
 */

export type Hand = 'left' | 'right';

/** What the bridge reads of an input source (a real XRInputSource, or a stand-in in the tests). */
export interface SourceLike {
  readonly handedness: string;
  readonly targetRayMode: string;
  readonly targetRaySpace: unknown;
  readonly gripSpace?: unknown;
  readonly hand?: unknown;
  readonly gamepad?: unknown;
  readonly profiles: readonly string[];
}

/** What the bridge needs of the session. */
export interface SessionLike {
  addEventListener(type: string, fn: (e: Event) => void): void;
  removeEventListener(type: string, fn: (e: Event) => void): void;
}

interface Button {
  pressed: boolean;
  touched: boolean;
  value: number;
}

/** The stand-in IWSDK sees for one pinch. */
export interface PinchSource extends SourceLike {
  readonly handedness: Hand;
  readonly gamepad: { readonly buttons: readonly Button[] };
  /** marks a stand-in (the real source is `source`) */
  readonly transient: true;
  readonly source: SourceLike;
}

interface Pinch {
  source: SourceLike;
  hand: Hand;
  stand: PinchSource;
  button: Button;
  /** presses and releases not shown yet, oldest first */
  queue: ('down' | 'up')[];
  /** just appeared: shown once with the button up before anything else */
  fresh: boolean;
  /** the session no longer lists the source */
  gone: boolean;
}

const TRANSIENT = 'transient-pointer';
/** the generic one-button layout IWSDK already knows: button 0 is select */
const PROFILE = 'generic-trigger';

/** The getter the session's prototype defines for `inputSources` (the real list). */
function rawGetter(session: object): (() => Iterable<SourceLike>) | null {
  for (let p: object | null = Object.getPrototypeOf(session); p; p = Object.getPrototypeOf(p)) {
    const d = Object.getOwnPropertyDescriptor(p, 'inputSources');
    if (d?.get) {
      const get = d.get;
      return () => get.call(session) as Iterable<SourceLike>;
    }
  }
  return null;
}

export class TransientBridge {
  /** a transient pointer has been seen in this session (so this headset selects by look and pinch) */
  seen = false;
  private readonly pinches: Pinch[] = [];
  private readonly raw: () => Iterable<SourceLike>;
  private installed = false;
  private lastFrame: unknown = undefined;
  private cache: { frame: unknown; version: number; list: SourceLike[] } | null = null;
  private version = 0;
  private readonly onChange = (e: Event): void => {
    const ev = e as Event & { added?: readonly SourceLike[]; removed?: readonly SourceLike[] };
    for (const s of ev.added ?? []) if (s.targetRayMode === TRANSIENT) this.track(s);
    for (const s of ev.removed ?? []) {
      const p = this.find(s);
      if (!p) continue;
      p.gone = true;
      // a source dropped while still held (no selectend): let it go
      if (this.heldAfterQueue(p)) p.queue.push('up');
      this.version++;
    }
  };
  private readonly onStart = (e: Event): void => {
    const src = (e as Event & { inputSource?: SourceLike }).inputSource;
    if (src?.targetRayMode !== TRANSIENT) return;
    const p = this.track(src);
    if (p && !this.heldAfterQueue(p)) p.queue.push('down');
  };
  private readonly onEnd = (e: Event): void => {
    const src = (e as Event & { inputSource?: SourceLike }).inputSource;
    if (src?.targetRayMode !== TRANSIENT) return;
    const p = this.find(src);
    if (p && this.heldAfterQueue(p)) p.queue.push('up');
  };

  /**
   * @param session the XR session
   * @param frame returns something that changes once per XR frame (the current XRFrame); the button
   *   of each stand-in moves on by one step when it changes
   */
  constructor(
    private readonly session: SessionLike,
    private readonly frame: () => unknown,
  ) {
    const raw = rawGetter(session);
    this.raw = raw ?? ((): Iterable<SourceLike> => []);
    session.addEventListener('inputsourceschange', this.onChange);
    session.addEventListener('selectstart', this.onStart);
    session.addEventListener('selectend', this.onEnd);
    // a pinch already under way when the bridge started
    for (const s of this.raw()) if (s.targetRayMode === TRANSIENT) this.track(s);
  }

  /** Stop: the session shows its own list again. */
  dispose(): void {
    this.session.removeEventListener('inputsourceschange', this.onChange);
    this.session.removeEventListener('selectstart', this.onStart);
    this.session.removeEventListener('selectend', this.onEnd);
    if (this.installed) delete (this.session as unknown as Record<string, unknown>).inputSources;
    this.installed = false;
    this.pinches.length = 0;
  }

  /** A pinch of this hand is being shown now (its ray is where you looked, then where your hand moved it). */
  pinching(hand: Hand): boolean {
    this.sources();
    return this.pinches.some((p) => p.hand === hand);
  }

  /** Is this input one of the bridge's stand-ins? */
  static isPinch(s: unknown): s is PinchSource {
    return !!s && (s as { transient?: unknown }).transient === true;
  }

  /** What the session lists now, with each pinch replaced by its stand-in. */
  sources(): SourceLike[] {
    this.step();
    const frame = this.frame();
    if (this.cache && this.cache.frame === frame && this.cache.version === this.version) return this.cache.list;
    const list: SourceLike[] = [];
    for (const s of this.raw()) if (s.targetRayMode !== TRANSIENT) list.push(s);
    // after the hands, as the session lists them: a stand-in is that hand's pointer while it pinches
    for (const hand of ['left', 'right'] as const) {
      const p = this.pinches.find((x) => x.hand === hand);
      if (p) list.push(p.stand);
    }
    this.cache = { frame, version: this.version, list };
    return list;
  }

  /** Once per frame: each stand-in's button moves on by one change; finished pinches go. */
  private step(): void {
    const frame = this.frame();
    if (frame === this.lastFrame) return;
    this.lastFrame = frame;
    for (const p of [...this.pinches]) {
      if (p.fresh) {
        p.fresh = false;
        continue;
      }
      const next = p.queue.shift();
      if (next) {
        const down = next === 'down';
        p.button.pressed = p.button.touched = down;
        p.button.value = down ? 1 : 0;
        this.version++;
      } else if (p.gone && !p.button.pressed) {
        this.pinches.splice(this.pinches.indexOf(p), 1);
        this.version++;
      }
    }
  }

  /** Is the button held once everything queued has been shown? */
  private heldAfterQueue(p: Pinch): boolean {
    const last = p.queue[p.queue.length - 1];
    return last ? last === 'down' : p.button.pressed;
  }

  private find(s: SourceLike): Pinch | undefined {
    return this.pinches.find((p) => p.source === s && !p.gone) ?? this.pinches.find((p) => p.source === s);
  }

  private track(s: SourceLike): Pinch | null {
    const known = this.find(s);
    if (known && !known.gone) return known;
    const taken = new Set(this.pinches.map((p) => p.hand));
    const said = s.handedness === 'left' || s.handedness === 'right' ? s.handedness : null;
    // a hand still finishing its last pinch makes way for its new one
    if (said && taken.has(said)) {
      const old = this.pinches.find((p) => p.hand === said)!;
      if (old.gone) {
        this.pinches.splice(this.pinches.indexOf(old), 1);
        taken.delete(said);
      }
    }
    const hand: Hand | undefined = said && !taken.has(said) ? said : !taken.has('right') ? 'right' : !taken.has('left') ? 'left' : undefined;
    if (!hand) return null; // a third pointer at once: ignored
    const button: Button = { pressed: false, touched: false, value: 0 };
    const gamepad = {
      id: 'transient-pointer',
      index: -1,
      connected: true,
      mapping: 'xr-standard',
      timestamp: 0,
      axes: [] as number[],
      buttons: [button],
      hapticActuators: [],
    };
    const stand: PinchSource = {
      handedness: hand,
      targetRayMode: TRANSIENT,
      get targetRaySpace() {
        return s.targetRaySpace;
      },
      get gripSpace() {
        return s.gripSpace ?? s.targetRaySpace;
      },
      hand: null,
      gamepad,
      profiles: [PROFILE],
      transient: true,
      source: s,
    };
    const p: Pinch = { source: s, hand, stand, button, queue: [], fresh: true, gone: false };
    this.pinches.push(p);
    this.seen = true;
    this.version++;
    this.install();
    return p;
  }

  /** Take over the session's `inputSources` (only once a transient pointer has shown up). */
  private install(): void {
    if (this.installed) return;
    this.installed = true;
    Object.defineProperty(this.session, 'inputSources', { configurable: true, get: () => this.sources() });
  }
}
