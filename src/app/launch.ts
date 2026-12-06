/**
 * Which window this page is, and what the windows of the store app tell each other.
 *
 * The Meta Quest store app has two windows over the same notes: the 2D page, and a headset window
 * (opened at ?xr=1) that goes straight into VR or mixed reality and closes when you leave it. The 2D
 * window cannot start a headset session itself, so its buttons open the headset window, and when that
 * closes it leaves a note (the handoff) saying what to show next. In a browser tab, the page does it
 * all itself.
 */
import { KEYS, local } from '../storage/local';

/** the store app's headset window (an Android activity of the app that opens this site at ?xr=1) */
export const XR_WINDOW = 'netnote://xr';

export type WindowKind = 'browser' | 'app' | 'headset';

export interface PageEnv {
  /** the Digital Goods API is there only inside a store app (a trusted web activity) */
  digitalGoods: boolean;
  /** shown as an installed app, without browser bars */
  standalone: boolean;
  search: string;
}

export function pageEnv(): PageEnv {
  return {
    digitalGoods: 'getDigitalGoodsService' in window,
    standalone: matchMedia('(display-mode: standalone)').matches,
    search: location.search,
  };
}

/** A browser tab, the store app's 2D window, or its headset window. */
export function windowKind(env: PageEnv): WindowKind {
  if (!(env.digitalGoods && env.standalone)) return 'browser';
  return new URLSearchParams(env.search).has('xr') ? 'headset' : 'app';
}

export type XrMode = 'vr' | 'ar';

/** The headset mode to go into: the one used last when it is available, else VR. */
export function lastMode(support: { ar: boolean }): XrMode {
  return local.get(KEYS.xrMode) === 'ar' && support.ar ? 'ar' : 'vr';
}

export function rememberMode(mode: XrMode): void {
  local.set(KEYS.xrMode, mode);
}

/** A new opening of the app or the page (the first time into the headset then starts dark). */
export function markLaunch(now = Date.now()): void {
  local.set(KEYS.launch, `${now}`);
}

/** What the headset window leaves for the 2D window: the note to show. */
export interface Handoff {
  open: string | null;
  at: number;
  /** the build of the page that left it (a 2D window still on an older build reloads first) */
  build?: string;
}

export function leaveHandoff(h: Handoff): void {
  local.setJSON(KEYS.handoff, h);
}

/** The handoff left for this window, if any (taken: it is acted on once). */
export function takeHandoff(): Handoff | null {
  const h = local.getJSON<Partial<Handoff> | null>(KEYS.handoff, null);
  if (local.get(KEYS.handoff) !== null) local.remove(KEYS.handoff);
  if (!h || typeof h !== 'object') return null;
  return { open: typeof h.open === 'string' ? h.open : null, at: Number(h.at) || 0, ...(typeof h.build === 'string' ? { build: h.build } : {}) };
}

/** The build the waiting handoff came from, without taking it. */
export function handoffBuild(): string | null {
  const h = local.getJSON<Partial<Handoff> | null>(KEYS.handoff, null);
  return h && typeof h.build === 'string' ? h.build : null;
}

/** Which build this page runs: the address of its own script (it changes with every release). */
export const BUILD = import.meta.url;

export function hasHandoff(): boolean {
  return local.get(KEYS.handoff) !== null;
}
