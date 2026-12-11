/**
 * The headset's onboarding: the guide of the first few minutes (every core gesture once, in the order
 * you need them, each step moving on when you actually do it) and the one-time tips for gestures you
 * meet later (each shown once, at the moment it would help).
 *
 * It only decides what to say and remembers what you have seen; the hint panel draws it, and the app
 * tells it what you did. Kept free of three.js and the scene so it can be tested on its own.
 */
import { t } from '../../app/i18n';
import { KEYS, local } from '../../storage/local';
import type { Gesture } from '../ui/hint';

/** the guide's steps, in order */
export type TourStep = 'clap' | 'read' | 'close' | 'move' | 'connect' | 'menu';
/** the gestures that are not taught up front: each is shown once, the first time it would help */
export type TipKey = 'flick' | 'stack' | 'throw' | 'lumen' | 'wall' | 'insights';

/** how long a tip stays up if you do not try it, ms */
export const TIP_MS = 10000;
/** never two tips close together, ms */
export const TIP_GAP_MS = 40000;
/** how long "that is everything" stays after the last step, ms */
const DONE_MS = 5000;

/** What the guide needs to know about the app right now. */
export interface GuideContext {
  immersive(): boolean;
  asleep(): boolean;
  /** a toast is showing: the guide waits for it */
  toasting(): boolean;
  /**
   * Only look and pinch (Apple Vision Pro without hand tracking): no claps, flicks, fists or finger
   * rings, so the guide asks for a pinch and leaves out the gestures that need tracked fingers.
   */
  lookAndPinch?(): boolean;
}

/** tips for gestures that need tracked fingers (or controllers) */
const FINGER_TIPS: readonly TipKey[] = ['flick', 'throw', 'lumen'];

/** Shows one line of guidance (empty text hides it). */
export type ShowHint = (text: string, step?: string, gesture?: Gesture) => void;

export class Onboarding {
  readonly tour: Record<TourStep, boolean> = { clap: false, read: false, close: false, move: false, connect: false, menu: false };
  /** tips shown (or gestures you already used) on this device */
  readonly tipsSeen = new Set<TipKey>();
  /** the tip on show now, if any */
  tip: { key: TipKey; until: number } | null = null;
  /** when the last tip was shown (the gap between tips runs from here) */
  tipAt = -Infinity;
  private finishedAt = 0;

  constructor(
    private readonly ctx: GuideContext,
    private readonly show: ShowHint,
    private readonly now: () => number = () => performance.now(),
  ) {}

  /** Pick up what was seen on this device before, and show the first hint. */
  start(): void {
    if (local.get(KEYS.xrTour) === '1') for (const k of Object.keys(this.tour) as TourStep[]) this.tour[k] = true;
    for (const k of local.getJSON<TipKey[]>(KEYS.xrTips, [])) this.tipsSeen.add(k);
    this.refresh();
  }

  /** The guide of the first few minutes is done (tips wait until then). */
  get complete(): boolean {
    return Object.values(this.tour).every(Boolean);
  }

  /** You did a step (early or in turn): it is never asked again. */
  done(step: TourStep): void {
    if (this.tour[step]) return;
    this.tour[step] = true;
    if (this.complete) {
      this.finishedAt = this.now();
      local.set(KEYS.xrTour, '1');
    }
    if (!this.ctx.toasting()) this.refresh();
  }

  /**
   * Offer a tip: only after the first guide, never one you already use, never two close together,
   * True when it is now on show.
   */
  offer(key: TipKey): boolean {
    const c = this.ctx;
    if (!c.immersive() || c.asleep() || !this.complete || this.tipsSeen.has(key) || this.tip) return false;
    if (c.lookAndPinch?.() && FINGER_TIPS.includes(key)) return false;
    const now = this.now();
    if (now - this.tipAt < TIP_GAP_MS || c.toasting()) return false;
    this.remember(key);
    this.tip = { key, until: now + TIP_MS };
    this.tipAt = now;
    this.refresh();
    return true;
  }

  /** You used the gesture: its tip is never needed (and goes away if it is up). */
  known(key: TipKey): void {
    this.remember(key);
    if (this.tip?.key === key) {
      this.tip = null;
      this.refresh();
    }
  }

  /** Let the next tip come straight away (one lesson that follows on from another). */
  allowNextTip(): void {
    this.tipAt = -Infinity;
  }

  /** Once a frame: a tip or the closing line that has been up long enough goes. */
  update(): void {
    const now = this.now();
    if (this.tip && now > this.tip.until) {
      this.tip = null;
      this.refresh();
    }
    if (this.finishedAt && now - this.finishedAt > DONE_MS && !this.ctx.toasting()) {
      this.finishedAt = 0;
      this.refresh();
    }
  }

  /** Show what fits now: wake up, the next step, the closing line, a tip, or nothing. */
  refresh(): void {
    const tr = t();
    // each step shows the movement itself (hand or controller), not only words
    const pinchOnly = !!this.ctx.lookAndPinch?.();
    const order: [TourStep, string, Gesture][] = [
      ['clap', tr.tipClap, 'clap'],
      ['read', tr.tipPinch, 'pinch'],
      ['close', pinchOnly ? tr.tipClosePinch : tr.tipClose, pinchOnly ? 'pinch' : 'flick'],
      ['move', pinchOnly ? tr.tipTwoHandsPinch : tr.tipTwoHands, 'twohand'],
      ['connect', tr.tipConnect, 'drag'],
      ['menu', tr.tipMenu, 'menu'],
    ];
    const i = order.findIndex(([k]) => !this.tour[k]);
    if (!this.ctx.immersive()) this.show('');
    else if (this.ctx.asleep()) this.show(pinchOnly ? tr.wakeHintPinch : tr.wakeHint, '', pinchOnly ? 'pinch' : 'clap');
    else if (i >= 0) this.show(order[i]![1], `${i + 1}/${order.length}`, order[i]![2]);
    else if (this.finishedAt && this.now() - this.finishedAt < DONE_MS) this.show(tr.xrTourDone);
    else if (this.tip) {
      const [text, gesture] = tipText(this.tip.key);
      this.show(text, tr.tipOnce, gesture);
    } else this.show('');
  }

  private remember(key: TipKey): void {
    if (this.tipsSeen.has(key)) return;
    this.tipsSeen.add(key);
    local.setJSON(KEYS.xrTips, [...this.tipsSeen]);
  }
}

function tipText(key: TipKey): [string, Gesture] {
  const tr = t();
  switch (key) {
    case 'flick':
      return [tr.tipFlick, 'flick'];
    case 'stack':
      return [tr.tipStack, 'drag'];
    case 'throw':
      return [tr.tipThrow, 'fist'];
    case 'lumen':
      return [tr.tipLumen, 'ring'];
    case 'wall':
      return [tr.xrTourWall, 'look'];
    case 'insights':
      return [tr.xrTourInsights, 'tap'];
  }
}
