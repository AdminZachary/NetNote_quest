/**
 * "Write later": what you marked in the headset to write about when you are back in the 2D page.
 * The headset is for arranging your thoughts; nothing there asks you to type. A mark is a note that
 * exists (its path) or one that does not yet (a title, maybe with a first draft).
 */
import type { Library } from './library';

export interface LaterItem {
  /** an existing note */
  path?: string;
  /** the note's name (for a note still to be written, the name it will get) */
  title: string;
  /** a first draft for a new note (from an insight) */
  body?: string;
  at: number;
}

const KEY = 'later';

/** What identifies a mark: the note's path, or the title of the note still to be written. */
export function laterKey(item: Pick<LaterItem, 'path' | 'title'>): string {
  return item.path ?? `new:${item.title}`;
}

export function cleanLater(raw: unknown): LaterItem[] {
  if (!Array.isArray(raw)) return [];
  const out: LaterItem[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const { path, title, body, at } = r as Partial<LaterItem>;
    if (typeof title !== 'string' || !title.trim()) continue;
    const item: LaterItem = { title, at: Number(at) || 0 };
    if (typeof path === 'string') item.path = path;
    if (typeof body === 'string' && body) item.body = body;
    const k = laterKey(item);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(item);
  }
  return out;
}

export async function readLater(lib: Library): Promise<LaterItem[]> {
  return cleanLater(await lib.getState<unknown>(KEY).catch(() => []));
}

/** Mark it, or take the mark away if it is there. True when it is marked now. */
export async function toggleLater(lib: Library, item: Omit<LaterItem, 'at'>): Promise<boolean> {
  const list = await readLater(lib);
  const k = laterKey(item);
  const i = list.findIndex((x) => laterKey(x) === k);
  if (i >= 0) list.splice(i, 1);
  else list.push({ ...item, at: Date.now() });
  await lib.setState(KEY, list);
  return i < 0;
}

export async function removeLater(lib: Library, key: string): Promise<void> {
  const list = await readLater(lib);
  const next = list.filter((x) => laterKey(x) !== key);
  if (next.length !== list.length) await lib.setState(KEY, next);
}
