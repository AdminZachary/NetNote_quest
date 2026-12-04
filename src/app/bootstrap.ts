/**
 * First-run and start-up decisions, kept out of the DOM so they are unit-tested:
 * which library to open, and seeding the bundled sample library the very first time.
 */
import type { ImportedFile } from '../storage/transfer';
import type { Library } from './library';

export const SAMPLE_NAME = 'Learning & memory (sample)';

/** Turn `import.meta.glob('/sample-vault/**')` output into importable files. */
export function sampleFiles(modules: Record<string, string>, now = Date.now()): ImportedFile[] {
  return Object.entries(modules)
    .map(([key, content]) => ({ path: key.replace(/^.*?sample-vault\//, ''), content, mtime: now }))
    .filter((f) => f.path && !f.path.startsWith('.'))
    .sort((a, b) => a.path.localeCompare(b.path));
}

/** The sample's pictures and PDFs (`import.meta.glob(..., { query: '?url' })` output), fetched. */
export async function sampleAttachments(urls: Record<string, string>, get: typeof fetch = fetch, now = Date.now()): Promise<ImportedFile[]> {
  const out = await Promise.all(
    Object.entries(urls).map(async ([key, url]): Promise<ImportedFile | null> => {
      try {
        const res = await get(url);
        if (!res.ok) return null;
        return { path: key.replace(/^.*?sample-vault\//, ''), bytes: new Uint8Array(await res.arrayBuffer()), mtime: now };
      } catch {
        return null;
      }
    }),
  );
  return out.filter((f): f is ImportedFile => !!f);
}

/** Paths of the sample's attachments, without fetching them. */
export function samplePaths(urls: Record<string, string>): string[] {
  return Object.keys(urls).map((k) => k.replace(/^.*?sample-vault\//, ''));
}

/**
 * Pick the library to open: the last one used if it still exists, otherwise the most recently
 * updated, otherwise a freshly seeded sample. Returns its id.
 */
export async function chooseLibrary(library: Library, sample: ImportedFile[], lastId: string | null): Promise<string> {
  const all = await library.list();
  if (lastId && all.some((v) => v.id === lastId)) return lastId;
  if (all.length) return [...all].sort((a, b) => b.updatedAt - a.updatedAt)[0]!.id;
  return library.add({ name: SAMPLE_NAME, origin: 'sample', files: sample });
}

/** notes added to the sample after its first versions (older sample libraries get them once) */
export const SAMPLE_ADDED = new Set(['Spacing and sleep notes.md']);

/**
 * A sample library seeded by an earlier version gets what the sample has gained since (new notes,
 * pictures, PDFs); nothing it already has is touched, and each file is offered once (one you deleted
 * does not come back). Call with the sample library open.
 */
export async function topUpSample(
  library: Library,
  sample: ImportedFile[],
  attachmentPaths: string[],
  attachments: () => Promise<ImportedFile[]>,
): Promise<number> {
  if (library.meta?.origin !== 'sample') return 0;
  const all = [...sample.map((f) => f.path), ...attachmentPaths];
  // libraries from before this list was kept had every note but the later notes and the attachments
  const offered = new Set((await library.getState<string[]>('sampleOffered')) ?? sample.map((f) => f.path).filter((p) => !SAMPLE_ADDED.has(p)));
  const missing = await library.missing(all.filter((p) => !offered.has(p)));
  let added = 0;
  if (missing.length) {
    const files = [...sample, ...(await attachments())].filter((f) => missing.includes(f.path));
    added = await library.addFiles(files);
  }
  await library.setState('sampleOffered', all);
  return added;
}
