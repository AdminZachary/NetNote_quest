import { describe, expect, it } from 'vitest';
import { Vault, unlinkText } from '../../src/core/vault/vault';

const drop = (t: string): boolean => t === 'B';

describe('unlink', () => {
  it('removes a Connections entry and its empty heading', () => {
    expect(unlinkText('# A\n\nText.\n\n## Connections\n- [[B]] — both about sleep\n', drop)).toBe('# A\n\nText.\n');
  });
  it('keeps other Connections entries', () => {
    expect(unlinkText('# A\n\n## Connections\n- [[B]] — x\n- [[C]] — y\n', drop)).toBe('# A\n\n## Connections\n- [[C]] — y\n');
  });
  it('removes one item of a Related line, or the line', () => {
    expect(unlinkText('Hi\n\nRelated: [[C]] · [[B]]\n', drop)).toBe('Hi\n\nRelated: [[C]]\n');
    expect(unlinkText('Hi\n\nRelated: [[B]] · [[C]]\n', drop)).toBe('Hi\n\nRelated: [[C]]\n');
    expect(unlinkText('Hi\n\nRelated: [[B]]\n', drop)).toBe('Hi\n');
  });
  it('turns a link in a sentence into its words', () => {
    expect(unlinkText('See [[B]] and [[B|the other]] here.\n', drop)).toBe('See B and the other here.\n');
  });
  it('leaves other links and code alone', () => {
    const t = 'A [[C]] and `[[B]]`.\n';
    expect(unlinkText(t, drop)).toBe(t);
  });
  it('unlinks both ways in a vault', () => {
    const v = Vault.from('t', [
      { path: 'A.md', content: '# A\n\nRelated: [[B]]\n', mtime: 1 },
      { path: 'B.md', content: '# B\n\nLike [[A]].\n', mtime: 1 },
    ]);
    const written = v.unlink('A.md', 'B.md');
    expect(written.sort()).toEqual(['A.md', 'B.md']);
    expect(v.notes.get('A.md')!.raw).toBe('# A\n');
    expect(v.notes.get('B.md')!.raw).toBe('# B\n\nLike A.\n');
    expect(v.view('A.md')!.outgoing.filter((o) => o.exists)).toEqual([]);
    expect(v.view('A.md')!.backlinks).toEqual([]);
  });
});
