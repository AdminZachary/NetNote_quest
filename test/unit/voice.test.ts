import { describe, expect, it } from 'vitest';
import { joinPhrase } from '../../src/xr/keyboard/voice';
import { keyRows } from '../../src/xr/ui/keyboard-panel';

describe('dictation', () => {
  it('puts a space between words, none after a space or at the start', () => {
    expect(joinPhrase('Hello', 'world')).toBe(' world');
    expect(joinPhrase('Hello ', 'world')).toBe('world');
    expect(joinPhrase('', ' world ')).toBe('world');
    expect(joinPhrase('abc', '   ')).toBe('');
  });
  it('no spaces between Chinese characters', () => {
    expect(joinPhrase('我想', '记一下')).toBe('记一下');
    expect(joinPhrase('note', '笔记')).toBe('笔记');
  });
});

describe('the headset keyboard', () => {
  it('has every letter, digits, Backspace, Return, the microphone and space', () => {
    const ids = keyRows('abc', false)
      .flat()
      .map((k) => k.id);
    for (const c of 'abcdefghijklmnopqrstuvwxyz0123456789') expect(ids).toContain('k:' + c);
    for (const id of ['back', 'enter', 'voice', 'space', 'shift', 'layer', 'left', 'right', 'system']) expect(ids).toContain(id);
  });
  it('shift gives capitals; the symbol layer has link and tag characters', () => {
    expect(
      keyRows('abc', true)
        .flat()
        .map((k) => k.label),
    ).toContain('Q');
    const sym = keyRows('sym', false)
      .flat()
      .map((k) => k.label);
    for (const c of ['[', ']', '#', '/']) expect(sym).toContain(c);
  });
  it('no two keys share a region', () => {
    for (const layer of ['abc', 'sym'] as const) {
      const ids = keyRows(layer, false)
        .flat()
        .map((k) => k.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
