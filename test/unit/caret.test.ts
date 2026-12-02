import { describe, expect, it } from 'vitest';
import { InsertSegment, deleteWordBefore, repairReplace, selectionOf, sentenceAt, singleLine, wordAt } from '../../src/xr/keyboard/text-input';
import { caretFromX, caretSpot, layoutText, scrollForCaret } from '../../src/xr/ui/text-layout';

const ctx = { measureText: (s: string) => ({ width: s.length * 10 }) } as unknown as CanvasRenderingContext2D;

describe('cursor editing', () => {
  it('deletes the word before the cursor, not at the end', () => {
    expect(deleteWordBefore('alpha beta gamma', 10)).toEqual({ text: 'alpha gamma', caret: 5 });
    expect(deleteWordBefore('alpha beta', 0)).toEqual({ text: 'alpha beta', caret: 0 });
  });
  it('puts a keystroke that wiped the text back at the cursor', () => {
    expect(repairReplace('hello world', 5, 'x', 'x')).toEqual({ text: 'hellox world', caret: 6 });
    expect(repairReplace('hello world', 5, 'hellox world', 'x')).toBeNull();
  });
});

describe('text layout with offsets', () => {
  const text = 'the quick brown fox\nend';
  const lines = layoutText(ctx, text, 100);
  it('wraps like the plain wrap and keeps source offsets', () => {
    expect(lines.map((l) => l.text)).toEqual(['the quick', 'brown fox', 'end']);
    for (const l of lines) expect(text.slice(l.start, l.start + l.text.length)).toBe(l.text);
  });
  it('places the caret on the right line', () => {
    expect(caretSpot(ctx, lines, text, 0)).toEqual({ line: 0, x: 0 });
    expect(caretSpot(ctx, lines, text, 10)).toEqual({ line: 1, x: 0 }); // at a soft wrap: next line
    expect(caretSpot(ctx, lines, text, 19)).toEqual({ line: 1, x: 90 }); // before the newline
    expect(caretSpot(ctx, lines, text, text.length)).toEqual({ line: 2, x: 30 });
  });
  it('moves on with each space typed at the end of a line', () => {
    for (const [t, x] of [
      ['end', 30],
      ['end ', 40],
      ['end  ', 50],
    ] as const) {
      const l = layoutText(ctx, t, 100);
      expect(caretSpot(ctx, l, t, t.length)).toEqual({ line: 0, x });
    }
  });
  it('turns a pinch position back into a caret index', () => {
    expect(caretFromX(ctx, lines[1]!, 26)).toBe(13);
    expect(caretFromX(ctx, lines[2]!, 999)).toBe(text.length);
  });
  it('keeps the caret line in view', () => {
    expect(scrollForCaret(0, 9, 12, 6)).toBe(4);
    expect(scrollForCaret(5, 1, 12, 6)).toBe(1);
    expect(scrollForCaret(3, 4, 12, 6)).toBe(3);
  });
  it('handles CJK and empty lines', () => {
    const t = '知识图谱\n\n记忆';
    const l = layoutText(ctx, t, 30);
    expect(l.map((x) => x.text)).toEqual(['知识图', '谱', '', '记忆']);
    expect(caretSpot(ctx, l, t, 5)).toEqual({ line: 2, x: 0 });
  });
});

describe('typing in the headset (the keyboard only knows its own buffer)', () => {
  it('inserts what you type at the cursor and never touches the rest', () => {
    const seg = InsertSegment.at('hello world', 5);
    expect(seg.apply('', 0)).toMatchObject({ text: 'hello world', caret: 5 });
    expect(seg.apply(',', 1)).toMatchObject({ text: 'hello, world', caret: 6 });
    expect(seg.apply(', big', 5)).toMatchObject({ text: 'hello, big world', caret: 10 });
    // the keyboard's own cursor moved inside the typed part
    expect(seg.apply(', big', 2)).toMatchObject({ caret: 7 });
    // backspacing all of it puts the text back as it was
    expect(seg.apply('', 0)).toMatchObject({ text: 'hello world', caret: 5 });
  });
  it('after moving the insertion point, what the keyboard already held is not inserted again', () => {
    const seg = InsertSegment.at('one two', 0, 'abc');
    expect(seg.apply('abc', 3)).toMatchObject({ text: 'one two', caret: 0 });
    expect(seg.apply('abcX', 4)).toMatchObject({ text: 'Xone two', caret: 1 });
    // the keyboard cleared its buffer and started again
    expect(seg.apply('Y', 1)).toMatchObject({ text: 'Yone two', caret: 1 });
  });
  it('backspacing into the old buffer inserts nothing here', () => {
    const seg = InsertSegment.at('one two', 3, 'abc');
    expect(seg.apply('ab', 2)).toMatchObject({ text: 'one two', caret: 3 });
    expect(seg.apply('abZ', 3)).toMatchObject({ text: 'oneZ two', caret: 4 });
  });
});

import { detectLocale } from '../../src/app/i18n';

describe('detectLocale', () => {
  it('follows the first (preferred) system language; anything not Chinese is English', () => {
    expect(detectLocale(['zh-CN', 'en'])).toBe('zh');
    expect(detectLocale(['zh-Hant-TW'])).toBe('zh');
    expect(detectLocale(['en-US', 'zh-CN'])).toBe('en');
    expect(detectLocale(['fr-FR'])).toBe('en');
    expect(detectLocale([])).toBe('en');
  });
});

describe('singleLine (one-line fields and the Quest Return key)', () => {
  it('takes a break typed at the cursor out and submits', () => {
    expect(singleLine('both about memory\n', 18)).toEqual({ text: 'both about memory', caret: 17, submitted: true });
  });
  it('takes pasted breaks out without submitting', () => {
    expect(singleLine('a\nb', 3)).toEqual({ text: 'ab', caret: 2, submitted: false });
  });
});

describe('selecting text to change it', () => {
  it('finds the word around the cursor (or just before it)', () => {
    expect(wordAt('Sleep helps memory.', 14)).toEqual([12, 18]);
    expect(wordAt('Sleep helps memory.', 18)).toEqual([12, 18]);
    expect(wordAt('Sleep helps', 5)).toEqual([0, 5]);
    const [a, b] = wordAt('睡眠有助记忆。', 2);
    expect(a).toBeLessThanOrEqual(2);
    expect(b).toBeGreaterThan(2);
    expect(b).toBeLessThanOrEqual(6);
  });
  it('finds the sentence around the cursor, end mark included', () => {
    const t = 'Sleep helps memory. Naps help too.';
    expect(t.slice(...sentenceAt(t, 3))).toBe('Sleep helps memory.');
    expect(t.slice(...sentenceAt(t, 25))).toBe('Naps help too.');
    const c = '睡眠很重要。午睡也有用！';
    expect(c.slice(...sentenceAt(c, 8))).toBe('午睡也有用！');
  });
  it('orders a selection either way and ignores an empty one', () => {
    expect(selectionOf({ caret: 2, anchor: 9 })).toEqual([2, 9]);
    expect(selectionOf({ caret: 4, anchor: 4 })).toBeNull();
    expect(selectionOf({ caret: 4, anchor: null })).toBeNull();
  });
});
