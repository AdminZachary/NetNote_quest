import { describe, expect, it } from 'vitest';
import { joinPhrase } from '../../src/xr/keyboard/voice';
import { cleanTranscript, whisperLanguage } from '../../src/xr/keyboard/whisper';
import { bendPoint, keyRows, unbendPoint } from '../../src/xr/ui/keyboard-panel';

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

describe('on-device dictation', () => {
  it('names the language for the model', () => {
    expect(whisperLanguage('zh-CN')).toBe('chinese');
    expect(whisperLanguage('en-US')).toBe('english');
    expect(whisperLanguage('xx')).toBeUndefined();
  });
  it('drops what the model writes for silence', () => {
    expect(cleanTranscript('  [BLANK_AUDIO] ')).toBe('');
    expect(cleanTranscript(' hello   world ')).toBe('hello world');
    expect(cleanTranscript('我想记一下')).toBe('我想记一下');
  });
});

describe('the arc keyboard', () => {
  it('its ends come round towards you, and every point unbends back to where it was', () => {
    const end = bendPoint(0.23, 0);
    expect(end.y).toBeLessThan(0);
    expect(bendPoint(0, 0.1).y).toBeCloseTo(0.1);
    for (const [x, y] of [
      [0.2, 0.05],
      [-0.21, 0.16],
      [0, 0],
    ] as const) {
      const b = bendPoint(x, y);
      const u = unbendPoint(b.x, b.y);
      expect(u.x).toBeCloseTo(x, 6);
      expect(u.y).toBeCloseTo(y, 6);
    }
  });
});
