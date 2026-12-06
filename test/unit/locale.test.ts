import { describe, expect, it } from 'vitest';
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
