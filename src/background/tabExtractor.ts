import type { ExtractedPage } from '../shared/types';
import { getHostname } from '../shared/url';

/**
 * Self-contained DOM extractor injected via chrome.scripting.executeScript.
 * Must NOT reference any external closure variables or module imports.
 */
function extractPageInline(): Omit<ExtractedPage, 'domain'> {
  const clean = (v: string) =>
    v.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();

  const body = document.body;
  const title = clean(document.title || '');
  const url = location.href;
  if (!body) {
    return {
      url,
      title,
      headings: [],
      prices: [],
      tables: [],
      text: '',
      charCount: 0,
      extractedAt: Date.now(),
    };
  }

  const clone = body.cloneNode(true) as HTMLElement;
  const removeSel = [
    'script',
    'style',
    'noscript',
    'svg',
    'iframe',
    'template',
    'canvas',
    '#siteray-selection-root',
    '#siteray-inspector-root',
    '[aria-hidden="true"]',
    '[hidden]',
  ];
  removeSel.forEach((sel) => clone.querySelectorAll(sel).forEach((el) => el.remove()));

  const clutterRe =
    /(cookie|consent|gdpr|banner|popup|modal|advert|adsense|ad-slot|ad-box|promo-bar|share-buttons|breadcrumb)/i;
  const all = Array.from(clone.querySelectorAll('*'));
  for (let i = all.length - 1; i >= 0; i--) {
    const el = all[i];
    if (!el.isConnected) continue;
    const tag = el.tagName.toLowerCase();
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (tag === 'nav' || tag === 'aside' || role === 'navigation' || role === 'banner') {
      el.remove();
      continue;
    }
    const idClass = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''}`;
    if (clutterRe.test(idClass) && tag !== 'main' && tag !== 'article' && (el.textContent || '').length < 2500) {
      el.remove();
    }
  }

  const root = clone.querySelector('main') || clone.querySelector('article') || clone;
  const headings: string[] = [];
  const tables: ExtractedPage['tables'] = [];
  const chunks: string[] = [];
  const seen = new Set<string>();

  const push = (val: string) => {
    const c = clean(val);
    if (!c || c.length < 2 || seen.has(c)) return;
    seen.add(c);
    chunks.push(c);
  };

  root.querySelectorAll('h1, h2, h3, h4, p, li, table').forEach((node) => {
    const tag = node.tagName.toLowerCase();
    if (tag !== 'table' && node.closest('table')) return;
    if (tag === 'table') {
      const trs = Array.from(node.querySelectorAll('tr'));
      const parsedRows = trs
        .map((tr) =>
          Array.from(tr.querySelectorAll('th, td')).map((c) => clean((c.textContent || '').replace(/\|/g, '/')))
        )
        .filter((r) => r.some(Boolean));
      if (parsedRows.length > 0) {
        const cols = Math.max(...parsedRows.map((r) => r.length));
        const norm = (r: string[]) => {
          const copy = [...r];
          while (copy.length < cols) copy.push('');
          return copy;
        };
        const headers = norm(parsedRows[0]);
        const rows = parsedRows.slice(1).map(norm);
        const markdown = [
          `| ${headers.join(' | ')} |`,
          `| ${headers.map(() => '---').join(' | ')} |`,
          ...rows.map((r) => `| ${r.join(' | ')} |`),
        ].join('\n');
        tables.push({ headers, rows, markdown });
        push(markdown);
      }
      return;
    }

    const txt = clean(node.textContent || '');
    if (!txt) return;
    if (/^h[1-4]$/.test(tag)) {
      headings.push(txt);
      push(`## ${txt}`);
    } else if (tag === 'li') {
      push(`- ${txt}`);
    } else {
      push(txt);
    }
  });

  const fullText = (chunks.join('\n\n') || clean(root.textContent || '')).slice(0, 9000);
  const priceRe =
    /(?:\d[\d\s.,]{0,14}\s*(?:сум|so['`‘’]?m|uzs|₽|руб\.?|\$|usd|€|eur|₸)(?:\s*\/\s*(?:мес|год|день|oy|month))?)|(?:\$\s*\d[\d\s.,]{0,12})|(?:€\s*\d[\d\s.,]{0,12})/gi;
  const priceSet = new Set<string>();
  const prices: string[] = [];
  let m: RegExpExecArray | null;
  while ((m = priceRe.exec(fullText)) !== null) {
    const val = clean(m[0]);
    if (val && !priceSet.has(val)) {
      priceSet.add(val);
      prices.push(val);
      if (prices.length >= 15) break;
    }
  }

  return {
    url,
    title,
    headings: headings.slice(0, 20),
    prices,
    tables: tables.slice(0, 5),
    text: fullText,
    charCount: fullText.length,
    extractedAt: Date.now(),
  };
}

export async function extractMultipleTabs(
  tabIds: number[]
): Promise<{ succeeded: ExtractedPage[]; failed: Array<{ tabId: number; error: string }> }> {
  const results = await Promise.allSettled(
    tabIds.map(async (tabId) => {
      const injected = await chrome.scripting.executeScript({
        target: { tabId },
        func: extractPageInline,
      });
      const result = injected[0]?.result;
      if (!result) {
        throw new Error('Не удалось извлечь содержимое вкладки.');
      }
      return {
        ...result,
        domain: getHostname(result.url),
      } satisfies ExtractedPage;
    })
  );

  const succeeded: ExtractedPage[] = [];
  const failed: Array<{ tabId: number; error: string }> = [];

  results.forEach((res, idx) => {
    const tabId = tabIds[idx];
    if (res.status === 'fulfilled') {
      succeeded.push(res.value);
    } else {
      failed.push({
        tabId,
        error: res.reason instanceof Error ? res.reason.message : String(res.reason),
      });
    }
  });

  return { succeeded, failed };
}
