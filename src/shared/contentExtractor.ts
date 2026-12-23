import { isProtectedUrl, getHostname } from '../shared/url';
import type { ExtractedPage, ExtractedTable } from '../shared/types';

const REMOVE_SELECTORS = [
  'script',
  'style',
  'noscript',
  'svg',
  'iframe',
  'template',
  'canvas',
  'audio',
  'video',
  'form[action*="search"]',
  '[aria-hidden="true"]',
  '[hidden]',
];

const CLUTTER_PATTERN =
  /(cookie|consent|gdpr|banner|popup|modal|overlay|advert|adsense|ad-slot|ad-box|ad-unit|promo-bar|newsletter-popup|social-share|share-buttons|breadcrumb|toolbar|skip-link)/i;

const PRICE_REGEX =
  /(?:\d[\d\s.,]{0,14}\s*(?:сум|so['`‘’]?m|uzs|₽|руб\.?|рублей|\$|usd|€|eur|₸|тенге|£|gbp)(?:\s*\/\s*(?:мес|месяц|год|день|шт|oy|month|yr|year))?)|(?:\$\s*\d[\d\s.,]{0,12})|(?:€\s*\d[\d\s.,]{0,12})/gi;

function cleanWhitespace(value: string): string {
  return value.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

function isClutterElement(el: Element): boolean {
  const tag = el.tagName.toLowerCase();
  if (tag === 'nav' || tag === 'aside') return true;
  if (tag === 'header' && !el.querySelector('h1')) {
    return true;
  }
  const role = (el.getAttribute('role') ?? '').toLowerCase();
  if (role === 'navigation' || role === 'banner' || role === 'dialog') {
    return true;
  }
  const idClass = `${el.id ?? ''} ${typeof el.className === 'string' ? el.className : ''}`;
  if (CLUTTER_PATTERN.test(idClass)) {
    // Protect main content containers that happen to mention words like "banner" in a child
    const textLen = (el.textContent ?? '').trim().length;
    if (tag === 'main' || tag === 'article' || textLen > 2500) {
      return false;
    }
    return true;
  }
  return false;
}

function tableToMarkdown(table: HTMLTableElement): ExtractedTable | null {
  const trList = Array.from(table.querySelectorAll('tr'));
  if (trList.length === 0) return null;

  const parsedRows: string[][] = [];
  for (const tr of trList) {
    const cells = Array.from(tr.querySelectorAll('th, td')).map((cell) =>
      cleanWhitespace((cell.textContent ?? '').replace(/\|/g, '/')).replace(/\n+/g, ' ')
    );
    if (cells.some((c) => c.length > 0)) {
      parsedRows.push(cells);
    }
  }
  if (parsedRows.length === 0) return null;

  const colCount = Math.max(...parsedRows.map((r) => r.length));
  const normalizeRow = (r: string[]) => {
    const copy = [...r];
    while (copy.length < colCount) copy.push('');
    return copy;
  };

  const headers = normalizeRow(parsedRows[0]);
  const rows = parsedRows.slice(1).map(normalizeRow);
  const sep = headers.map(() => '---');
  const lines = [
    `| ${headers.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...rows.map((r) => `| ${r.join(' | ')} |`),
  ];

  return {
    headers,
    rows,
    markdown: lines.join('\n'),
  };
}

export function extractPageContent(doc: Document, url: string, maxChars = 18000): ExtractedPage {
  const body = doc.body;
  const title = cleanWhitespace(doc.title || '');
  const domain = getHostname(url);

  if (!body) {
    return {
      url,
      title,
      domain,
      headings: [],
      prices: [],
      tables: [],
      text: '',
      charCount: 0,
      extractedAt: Date.now(),
    };
  }

  const clone = body.cloneNode(true) as HTMLElement;

  // Remove SiteRay injected roots if present
  clone.querySelectorAll('#siteray-selection-root, #siteray-inspector-root').forEach((n) => n.remove());

  for (const selector of REMOVE_SELECTORS) {
    clone.querySelectorAll(selector).forEach((el) => el.remove());
  }

  // Remove clutter nodes in reverse document order to avoid skipping siblings
  const candidates = Array.from(clone.querySelectorAll('*'));
  for (let i = candidates.length - 1; i >= 0; i--) {
    const el = candidates[i];
    if (!el.isConnected) continue;
    if (isClutterElement(el)) {
      el.remove();
    }
  }

  // Remove small footer without pricing/contact substance
  clone.querySelectorAll('footer').forEach((footer) => {
    const txt = (footer.textContent ?? '').trim();
    if (txt.length < 400 && !PRICE_REGEX.test(txt)) {
      footer.remove();
    }
    PRICE_REGEX.lastIndex = 0;
  });

  const root =
    clone.querySelector('main') ||
    clone.querySelector('article') ||
    clone.querySelector('[role="main"]') ||
    clone;

  const headings: string[] = [];
  const tables: ExtractedTable[] = [];
  const chunks: string[] = [];
  const seenText = new Set<string>();

  const pushChunk = (raw: string) => {
    const cleaned = cleanWhitespace(raw);
    if (!cleaned || cleaned.length < 2) return;
    if (seenText.has(cleaned)) return;
    seenText.add(cleaned);
    chunks.push(cleaned);
  };

  // Walk meaningful semantic blocks
  const blockNodes = root.querySelectorAll('h1, h2, h3, h4, h5, h6, p, li, blockquote, dt, dd, table');
  if (blockNodes.length > 0) {
    blockNodes.forEach((node) => {
      const tag = node.tagName.toLowerCase();
      // Skip nested paragraphs/lists inside tables that are already formatted as Markdown
      if (tag !== 'table' && node.closest('table')) return;

      if (tag === 'table') {
        const parsed = tableToMarkdown(node as HTMLTableElement);
        if (parsed) {
          tables.push(parsed);
          pushChunk(`\n${parsed.markdown}\n`);
        }
        return;
      }

      const txt = cleanWhitespace(node.textContent ?? '');
      if (!txt) return;

      if (/^h[1-6]$/.test(tag)) {
        const level = Number(tag[1]);
        const prefix = '#'.repeat(Math.min(level, 4));
        headings.push(txt);
        pushChunk(`${prefix} ${txt}`);
      } else if (tag === 'li') {
        pushChunk(`- ${txt}`);
      } else if (tag === 'blockquote') {
        pushChunk(`> ${txt}`);
      } else {
        pushChunk(txt);
      }
    });
  } else {
    pushChunk(root.textContent ?? '');
  }

  let fullText = chunks.join('\n\n');

  // Extract unique prices preserving order
  const priceSet = new Set<string>();
  const prices: string[] = [];
  const rawForPrices = fullText || root.textContent || '';
  PRICE_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PRICE_REGEX.exec(rawForPrices)) !== null) {
    const val = cleanWhitespace(match[0]);
    if (val && !priceSet.has(val)) {
      priceSet.add(val);
      prices.push(val);
      if (prices.length >= 25) break;
    }
  }

  // Smart truncation preserving tables, prices & headings
  if (fullText.length > maxChars) {
    const tableBlocks = tables.map((t) => t.markdown).join('\n\n');
    const summaryPrefix = [
      headings.length ? `Заголовки:\n${headings.slice(0, 15).join(' | ')}` : '',
      prices.length ? `Найденные цены:\n${prices.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join('\n');
    const reserve = Math.min(tableBlocks.length + summaryPrefix.length + 120, Math.floor(maxChars * 0.45));
    const mainBudget = Math.max(2000, maxChars - reserve);
    fullText = `${fullText.slice(0, mainBudget)}\n\n[...сокращено...]\n\n${summaryPrefix}${tableBlocks ? `\n\n${tableBlocks.slice(0, Math.floor(maxChars * 0.3))}` : ''}`;
  }

  return {
    url: isProtectedUrl(url) ? url : url,
    title,
    domain,
    headings: headings.slice(0, 30),
    prices,
    tables: tables.slice(0, 10),
    text: fullText.trim(),
    charCount: fullText.trim().length,
    extractedAt: Date.now(),
  };
}
