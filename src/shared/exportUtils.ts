import type { ComparisonResult } from './types';

function escapeCsvCell(value: string): string {
  const normalized = value.replace(/\r?\n/g, ' ').trim();
  if (/[",;\n]/.test(normalized)) {
    return `"${normalized.replace(/"/g, '""')}"`;
  }
  return normalized;
}

export function comparisonToMarkdown(result: ComparisonResult): string {
  const lines: string[] = [];
  lines.push(`# ${result.title || 'Сравнение вкладок'}`);
  if (result.goal) {
    lines.push('');
    lines.push(`**Критерий / цель:** ${result.goal}`);
  }
  lines.push('');

  const headers = ['Критерий', ...result.tabs.map((t) => `${t.title} (${t.domain})`)];
  lines.push(`| ${headers.map((h) => h.replace(/\|/g, '/')).join(' | ')} |`);
  lines.push(`| ${headers.map(() => '---').join(' | ')} |`);

  for (const row of result.rows) {
    const cells = [
      row.criterion,
      ...result.tabs.map((_, idx) => {
        const val = (row.values[idx] ?? '').replace(/\|/g, '/').replace(/\n+/g, ' ');
        return row.bestTabIndex === idx ? `**${val} (лучшее)**` : val;
      }),
    ];
    lines.push(`| ${cells.join(' | ')} |`);
  }

  lines.push('');
  lines.push('## Итоговый вердикт');
  lines.push('');
  if (result.verdict.winnerLabel) {
    lines.push(`**Лидер:** ${result.verdict.winnerLabel}`);
    lines.push('');
  }
  lines.push(result.verdict.summary);
  if (result.verdict.reasoning.length > 0) {
    lines.push('');
    for (const reason of result.verdict.reasoning) {
      lines.push(`- ${reason}`);
    }
  }

  return lines.join('\n');
}

export function comparisonToCsv(result: ComparisonResult): string {
  const headerRow = ['Критерий', 'Категория', ...result.tabs.map((t) => `${t.title} (${t.domain})`), 'Лучший вариант'];
  const rows: string[][] = [headerRow];

  for (const row of result.rows) {
    const bestLabel =
      row.bestTabIndex !== null && result.tabs[row.bestTabIndex]
        ? result.tabs[row.bestTabIndex].title
        : '';
    rows.push([
      row.criterion,
      row.category,
      ...result.tabs.map((_, idx) => row.values[idx] ?? ''),
      bestLabel,
    ]);
  }

  if (result.verdict.summary) {
    rows.push([
      'Итоговый вердикт',
      'verdict',
      ...result.tabs.map((_, idx) =>
        result.verdict.winnerTabIndex === idx ? `Лидер: ${result.verdict.summary}` : ''
      ),
      result.verdict.winnerLabel,
    ]);
  }

  const csvBody = rows.map((r) => r.map(escapeCsvCell).join(',')).join('\r\n');
  // Prefix UTF-8 BOM for proper Cyrillic/Uzbek rendering in Microsoft Excel
  return `\uFEFF${csvBody}`;
}
