/** Small text helpers for how the 2D window shows a note. */

/** A note's front matter block (with its closing line) and the rest. */
export function splitFrontMatter(raw: string): { fm: string; body: string } {
  const m = /^\ufeff?---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/.exec(raw);
  return m ? { fm: m[0], body: raw.slice(m[0].length) } : { fm: '', body: raw };
}

/** "created 2026-09-26 · tags focus" from a front matter block. */
export function propsSummary(fm: string): string {
  return fm
    .split(/\r?\n/)
    .slice(1, -1)
    .map((l) => /^([\w-]+):\s*(.*)$/.exec(l.trim()))
    .filter((m): m is RegExpExecArray => !!m)
    .map((m) => `${m[1]} ${m[2].replace(/^\[|\]$/g, '')}`.trim())
    .join(' · ')
    .slice(0, 80);
}

export function firstLine(content: string, name: string): string {
  for (const l of content.replace(/^\ufeff?---\r?\n[\s\S]*?\r?\n---\r?\n?/, '').split('\n')) {
    if (/^#\s/.test(l)) continue;
    const s = l
      .replace(/^#+\s*|^[-*+]\s+|^>\s*/g, '')
      .replace(/!?\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g, (_m, target: string, alias?: string) => alias ?? target)
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/(\*\*|\*|`|==|~~)(?=\S)(.+?)(?<=\S)\1/g, '$2')
      .trim();
    if (s && s !== name) return s.length > 90 ? s.slice(0, 90) + '…' : s;
  }
  return '';
}
