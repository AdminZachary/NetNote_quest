import { describe, expect, it } from 'vitest';
import { inlineRuns, parseBlocks } from '../../src/xr/ui/rich-text';
import { Library } from '../../src/app/library';
import { MemoryStore } from '../../src/storage/store';
import { sampleAttachments, samplePaths } from '../../src/app/bootstrap';

describe('embedded pictures and PDFs in a note', () => {
  it('a line that is only an embed becomes an embed block, in both ways of writing it', () => {
    const b = parseBlocks('Intro\n\n![[chart.png]]\n\n![A night](images/sleep%20cycle.png)\n\n![[paper.pdf|300]]\n\nMore text');
    const em = b.filter((x) => x.kind === 'embed').map((x) => ({ target: x.runs[0]!.target, text: x.runs[0]!.text }));
    expect(em).toEqual([
      { target: 'chart.png', text: 'chart.png' },
      { target: 'images/sleep cycle.png', text: 'A night' },
      // `|300` is a width in Obsidian, not a caption
      { target: 'paper.pdf', text: 'paper.pdf' },
    ]);
  });
  it('an embed in the middle of a sentence reads as a link (no stray "!")', () => {
    const runs = inlineRuns('see ![[chart.png]] and ![x](a.png) here');
    expect(runs.map((r) => r.text).join('')).toBe('see chart.png and x here');
    expect(runs.filter((r) => r.target).map((r) => r.target)).toEqual(['chart.png', 'a.png']);
  });
});

describe('adding files to an existing library (the sample gaining pictures and PDFs)', () => {
  it('adds only what is missing, keeps what is there, and opens the library again with them', async () => {
    const lib = new Library(new MemoryStore());
    const id = await lib.add({ name: 'S', origin: 'sample', files: [{ path: 'A.md', content: '# A edited', mtime: 1 }] });
    await lib.open(id);
    expect(await lib.missing(['A.md', 'B.md', 'pic.png'])).toEqual(['B.md', 'pic.png']);
    const n = await lib.addFiles([
      { path: 'A.md', content: '# A original', mtime: 2 },
      { path: 'B.md', content: '![[pic.png]]', mtime: 2 },
      { path: 'pic.png', bytes: new Uint8Array([1, 2, 3]), mtime: 2 },
    ]);
    expect(n).toBe(2);
    expect(lib.vault!.notes.get('A.md')!.raw).toBe('# A edited');
    expect(lib.vault!.notes.has('B.md')).toBe(true);
    expect(lib.vault!.attachments.get('pic.png')?.kind).toBe('image');
    expect(await lib.addFiles([{ path: 'B.md', content: 'x', mtime: 3 }])).toBe(0);
  });
  it('fetches the sample attachments by URL (skipping any that fail)', async () => {
    const get = (async (url: string) =>
      url === 'bad' ? new Response(null, { status: 404 }) : new Response(new Uint8Array([7, 7]))) as unknown as typeof fetch;
    const files = await sampleAttachments({ '/sample-vault/images/a.png': 'ok', '/sample-vault/b.pdf': 'bad' }, get, 9);
    expect(files.map((f) => [f.path, f.bytes?.length, f.mtime])).toEqual([['images/a.png', 2, 9]]);
    expect(samplePaths({ '/sample-vault/images/a.png': 'x' })).toEqual(['images/a.png']);
  });
});
