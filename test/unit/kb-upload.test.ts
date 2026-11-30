import { describe, expect, it } from 'vitest';
import { KbUpload, redact } from '../../src/app/kb-upload';

describe('keyboard log upload', () => {
  it('never sends what was typed, only its shape', () => {
    expect(redact('input insertText " hhv1" → "Walking 你好 2!" sel 0-0')).toBe('input insertText " aaa0" → "aaaaaaa 字字 0!" sel 0-0');
    expect(redact('keydown Unidentified')).toBe('keydown Unidentified');
  });
  it('sends in batches small enough for the relay, tagged with this page load', async () => {
    const sent: string[] = [];
    const u = new KbUpload(async (b) => sent.push(b));
    for (let i = 0; i < 300; i++) u.push(`${i} input insertText "abc" → "abc"`);
    await u.flush();
    expect(sent.length).toBeGreaterThan(1);
    expect(sent.every((b) => b.length < 4000)).toBe(true);
    expect(sent.join('').split('\n').filter(Boolean).length).toBe(300);
    expect(sent[0]!.startsWith(`[${u.id}] 0 `)).toBe(true);
  });
});
