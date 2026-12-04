import { describe, expect, it } from 'vitest';
import { firstLine, propsSummary, splitFrontMatter } from '../../src/web/note-text';

describe('note text in the 2D window', () => {
  it('splits front matter from the body and puts it back unchanged', () => {
    const raw = '---\ncreated: 2026-09-26\ntags: [focus, sleep]\n---\n# Title\n\nBody';
    const { fm, body } = splitFrontMatter(raw);
    expect(fm).toBe('---\ncreated: 2026-09-26\ntags: [focus, sleep]\n---\n');
    expect(body).toBe('# Title\n\nBody');
    expect(fm + body).toBe(raw);
  });

  it('leaves a note without front matter alone', () => {
    expect(splitFrontMatter('# Hi\n---\nx')).toEqual({ fm: '', body: '# Hi\n---\nx' });
    expect(splitFrontMatter('---\nunclosed')).toEqual({ fm: '', body: '---\nunclosed' });
  });

  it('handles CRLF and a file that is only front matter', () => {
    const raw = '---\r\ncreated: 1\r\n---';
    expect(splitFrontMatter(raw)).toEqual({ fm: raw, body: '' });
  });

  it('summarises properties on one line', () => {
    expect(propsSummary('---\ncreated: 2026-09-26\ntags: [focus, sleep]\n---\n')).toBe('created 2026-09-26 · tags focus, sleep');
  });

  it('previews a note without link or emphasis marks', () => {
    expect(firstLine('Caffeine blocks adenosine. I drink it before [[Deep work]].', 'Coffee')).toBe('Caffeine blocks adenosine. I drink it before Deep work.');
    expect(firstLine('See [[Sleep|rest]] and **this** and [site](https://x.y).', 'n')).toBe('See rest and this and site.');
    expect(firstLine('---\na: 1\n---\n# Name\n\n- first item', 'Name')).toBe('first item');
  });
});
