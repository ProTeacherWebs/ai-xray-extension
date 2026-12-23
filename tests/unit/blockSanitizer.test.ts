import { describe, expect, it } from 'vitest';
import { sanitizeGeneratedBlockHtml } from '../../src/shared/blockSanitizer';

describe('sanitizeGeneratedBlockHtml', () => {
  it('preserves safe inline script and ensures referrerpolicy on images', () => {
    const input = `
      <section class="cb-block-1">
        <img src="https://example.com/photo.jpg" alt="Demo">
        <button data-tab="a">Tab A</button>
        <script>
          const observer = new IntersectionObserver(() => {});
          document.querySelectorAll('[data-tab]').forEach(btn => btn.addEventListener('click', () => {}));
        </script>
      </section>
    `;
    const out = sanitizeGeneratedBlockHtml(input);
    expect(out).toContain('IntersectionObserver');
    expect(out).toContain('referrerpolicy="no-referrer"');
    expect(out).toContain('<script>');
  });

  it('strips external scripts, iframes, inline handlers and dangerous script APIs', () => {
    const input = `
      <div onclick="alert(1)">
        <script src="https://evil.example/x.js"></script>
        <script>console.log(document.cookie);</script>
        <iframe src="https://evil.example"></iframe>
        <a href="javascript:alert(2)">Bad</a>
      </div>
    `;
    const out = sanitizeGeneratedBlockHtml(input);
    expect(out).not.toContain('evil.example/x.js');
    expect(out).not.toContain('document.cookie');
    expect(out).not.toContain('<iframe');
    expect(out).not.toContain('onclick=');
    expect(out).not.toContain('javascript:');
  });
});
