import { describe, expect, it } from 'vitest';
import { getHostname, getProtectedReason, isProtectedUrl, normalizePageKey } from '../../src/shared/url';

describe('url helpers', () => {
  it('flags protected browser and Web Store URLs', () => {
    expect(isProtectedUrl('chrome://extensions')).toBe(true);
    expect(isProtectedUrl('chrome-extension://abcdef/sidepanel.html')).toBe(true);
    expect(isProtectedUrl('about:blank')).toBe(true);
    expect(isProtectedUrl('')).toBe(true);
    expect(isProtectedUrl('https://chromewebstore.google.com/detail/test')).toBe(true);
    expect(isProtectedUrl('https://chrome.google.com/webstore/category/extensions')).toBe(true);
    expect(getProtectedReason('chrome://settings')).toBeTruthy();
  });

  it('allows normal http/https pages', () => {
    expect(isProtectedUrl('https://example.com/tariffs')).toBe(false);
    expect(isProtectedUrl('http://localhost:3000/demo')).toBe(false);
    expect(getProtectedReason('https://example.com')).toBeNull();
  });

  it('normalizes page keys without hash or trailing slash', () => {
    expect(normalizePageKey('https://example.com/pricing/#top')).toBe('https://example.com/pricing');
    expect(normalizePageKey('https://example.com/pricing/?plan=pro#faq')).toBe(
      'https://example.com/pricing?plan=pro'
    );
  });

  it('extracts hostname without www prefix', () => {
    expect(getHostname('https://www.kun.uz/news/2026')).toBe('kun.uz');
    expect(getHostname('invalid')).toBe('');
  });
});
