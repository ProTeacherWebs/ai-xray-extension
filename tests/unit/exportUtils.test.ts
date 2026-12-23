import { describe, expect, it } from 'vitest';
import { comparisonToCsv, comparisonToMarkdown } from '../../src/shared/exportUtils';
import type { ComparisonResult } from '../../src/shared/types';

const sample: ComparisonResult = {
  title: 'Сравнение ноутбуков',
  goal: 'Для учёбы до 5 млн сум',
  tabs: [
    { tabId: 1, title: 'Ноутбук A', domain: 'shop-a.uz', url: 'https://shop-a.uz/a' },
    { tabId: 2, title: 'Ноутбук B, PRO', domain: 'shop-b.uz', url: 'https://shop-b.uz/b' },
  ],
  rows: [
    {
      criterion: 'Цена',
      category: 'price',
      values: ['4 600 000 сум', '5 200 000 сум'],
      bestTabIndex: 0,
    },
    {
      criterion: 'Оперативная память',
      category: 'specs',
      values: ['8 ГБ', '16 ГБ, "DDR5"'],
      bestTabIndex: 1,
    },
  ],
  verdict: {
    winnerTabIndex: 0,
    winnerLabel: 'Ноутбук A',
    summary: 'Лучше укладывается в бюджет.',
    reasoning: ['Дешевле на 600 000 сум'],
  },
  provider: 'gemini',
  generatedAt: Date.now(),
};

describe('exportUtils', () => {
  it('generates Markdown table with best marker and verdict', () => {
    const md = comparisonToMarkdown(sample);
    expect(md).toContain('# Сравнение ноутбуков');
    expect(md).toContain('**4 600 000 сум (лучшее)**');
    expect(md).toContain('## Итоговый вердикт');
    expect(md).toContain('Ноутбук A');
  });

  it('generates RFC4180 CSV with UTF-8 BOM and proper escaping', () => {
    const csv = comparisonToCsv(sample);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"Ноутбук B, PRO (shop-b.uz)"');
    expect(csv).toContain('"16 ГБ, ""DDR5"""');
  });
});
