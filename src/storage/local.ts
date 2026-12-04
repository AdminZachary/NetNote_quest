/**
 * Small settings kept in this browser (localStorage): every key the app uses, in one place, and
 * reads and writes that never throw. Storage can be blocked (private mode, a full disk, a sandboxed
 * frame); then reads give nothing and writes are dropped, and the app simply behaves as on a first
 * visit. The notes themselves live in IndexedDB (store.ts), never here.
 */

export const KEYS = {
  /** the library opened last */
  last: 'netnote.last',
  /** the 2D tour was seen, in a browser tab / in the store app (each has its own tour) */
  tour: 'netnote.tour.v1',
  tourApp: 'netnote.tour.app.v1',
  /** the headset guide was finished on this device */
  xrTour: 'netnote.xrtour.v3',
  /** the one-time tips for gestures met later, shown or already known on this device */
  xrTips: 'netnote.xrtips.v1',
  /** the headset mode used last: 'vr' or 'ar' */
  xrMode: 'netnote.xrmode',
  /** set by the 2D page each time the app (or the page) is opened */
  launch: 'netnote.launch',
  /** the opening in which everything was last clapped awake */
  wokeLaunch: 'netnote.wokeLaunch',
  /** what the headset window hands back to the 2D window when it closes */
  handoff: 'netnote.handoff',
  /** sound, companion, motion */
  prefs: 'netnote.prefs',
  /** the keyboard diagnostics log */
  kbLog: 'netnote.kblog',
} as const;

export type Key = (typeof KEYS)[keyof typeof KEYS];

export const local = {
  get(key: Key): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: Key, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* blocked or full: this visit only */
    }
  },
  remove(key: Key): void {
    try {
      localStorage.removeItem(key);
    } catch {
      /* fine */
    }
  },
  /** The stored JSON, or `fallback` when missing, blocked or not valid JSON. */
  getJSON<T>(key: Key, fallback: T): T {
    const raw = this.get(key);
    if (raw === null) return fallback;
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  },
  setJSON(key: Key, value: unknown): void {
    this.set(key, JSON.stringify(value));
  },
};
