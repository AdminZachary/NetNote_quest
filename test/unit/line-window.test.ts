import { describe, expect, it } from 'vitest';
import { LineWindow } from '../../src/xr/keyboard/text-input';

describe('LineWindow (the line offered to the headset keyboard)', () => {
  it('offers the line the cursor is in, with the cursor in it', () => {
    const r = LineWindow.around('one\ntwo lines\nthree', 7)!;
    expect(r.win.last).toBe('two lines');
    expect(r.at).toBe(3);
    expect(r.win.head).toBe('one\n');
    expect(r.win.tail).toBe('\nthree');
  });
  it('offers nothing for a line too short to tell an edit from a wipe', () => {
    expect(LineWindow.around('ab', 2)).toBeNull();
    expect(LineWindow.around('long line\n\nmore', 10)).toBeNull();
  });
  it('a long line is offered only around the cursor', () => {
    const text = 'x'.repeat(1000);
    const r = LineWindow.around(text, 500)!;
    expect(r.win.last.length).toBe(240);
    expect(r.win.head.length + r.at).toBe(500);
  });
  it('takes edits of the line, anywhere in it', () => {
    const w = LineWindow.around('a\nWalking helps\nb', 5)!.win;
    expect(w.apply('Walking help')).toEqual({ text: 'a\nWalking help\nb', caret: 14 });
    expect(w.apply('Walkng help')).toEqual({ text: 'a\nWalkng help\nb', caret: 6 });
  });
  it('tells a keyboard that wrote its own buffer over the line', () => {
    const w = LineWindow.around('Walking helps', 13)!.win;
    expect(w.apply('a')).toBeNull();
    expect(w.apply('W')).toBeNull();
    expect(new LineWindow('', '', 'abcd').apply('a')).toBeNull();
  });
  it('once it has taken the line, every write is the whole line', () => {
    const w = new LineWindow('', '', 'Walking helps');
    w.apply('Walking help');
    expect(w.apply('Running')).toEqual({ text: 'Running', caret: 7 });
    expect(w.apply('')).toEqual({ text: '', caret: 0 });
  });
});
