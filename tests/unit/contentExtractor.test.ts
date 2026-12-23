import { describe, expect, it } from 'vitest';
import { extractPageContent } from '../../src/shared/contentExtractor';

describe('extractPageContent', () => {
  it('removes scripts, ads, cookie banners, nav while keeping headings, prices, lists and tables', () => {
    document.title = 'Тарифы Cloud';
    document.body.innerHTML = `
      <nav><a href="/">Главная</a><a href="/about">О нас</a></nav>
      <div class="cookie-banner">Мы используем cookies для аналитики</div>
      <div id="ad-slot-1">Реклама партнёров</div>
      <script>console.log("secret script")</script>
      <main>
        <h1>Облачный тариф Pro</h1>
        <p>Стоимость подписки составляет 150 000 сум/мес при оплате за год.</p>
        <ul>
          <li>50 ГБ SSD хранилища</li>
          <li>Автопродление включено по умолчанию</li>
        </ul>
        <table>
          <tr><th>Тариф</th><th>Цена</th></tr>
          <tr><td>Start</td><td>50 000 сум</td></tr>
          <tr><td>Pro</td><td>150 000 сум</td></tr>
        </table>
      </main>
    `;

    const extracted = extractPageContent(document, 'https://example.com/pricing');
    expect(extracted.title).toBe('Тарифы Cloud');
    expect(extracted.domain).toBe('example.com');
    expect(extracted.headings).toContain('Облачный тариф Pro');
    expect(extracted.text).not.toContain('secret script');
    expect(extracted.text).not.toContain('Мы используем cookies');
    expect(extracted.text).not.toContain('Реклама партнёров');
    expect(extracted.text).toContain('| Тариф | Цена |');
    expect(extracted.tables.length).toBe(1);
    expect(extracted.prices.some((p) => p.includes('150 000 сум'))).toBe(true);
  });
});
