const STYLE_ID = 'siteray-highlight-style';
const HIGHLIGHT_ATTR = 'data-siteray-highlight';
const BLOCK_HIGHLIGHT_ATTR = 'data-siteray-block-highlight';

function ensureStyles(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    mark[${HIGHLIGHT_ATTR}="true"] {
      background: rgba(232, 111, 82, 0.34) !important;
      color: inherit !important;
      padding: 1px 3px !important;
      border-radius: 4px !important;
      box-shadow: 0 0 0 2px rgba(200, 75, 49, 0.55) !important;
      animation: siteray-quote-pulse 1.1s ease-in-out 3 !important;
    }
    [${BLOCK_HIGHLIGHT_ATTR}="true"] {
      outline: 2px solid #c84b31 !important;
      outline-offset: 4px !important;
      background-color: rgba(232, 111, 82, 0.14) !important;
      border-radius: 6px !important;
      animation: siteray-block-pulse 1.1s ease-in-out 3 !important;
    }
    @keyframes siteray-quote-pulse {
      0%, 100% {
        box-shadow: 0 0 0 2px rgba(200, 75, 49, 0.45);
        background-color: rgba(232, 111, 82, 0.28);
      }
      50% {
        box-shadow: 0 0 0 6px rgba(200, 75, 49, 0.18);
        background-color: rgba(232, 111, 82, 0.52);
      }
    }
    @keyframes siteray-block-pulse {
      0%, 100% {
        outline-color: rgba(200, 75, 49, 0.65);
      }
      50% {
        outline-color: rgba(232, 111, 82, 1);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      mark[${HIGHLIGHT_ATTR}="true"],
      [${BLOCK_HIGHLIGHT_ATTR}="true"] {
        animation: none !important;
      }
    }
  `;
  (document.head || document.documentElement).appendChild(style);
}

export function clearHighlights(): void {
  document.querySelectorAll(`mark[${HIGHLIGHT_ATTR}="true"]`).forEach((mark) => {
    const parent = mark.parentNode;
    if (!parent) return;
    while (mark.firstChild) {
      parent.insertBefore(mark.firstChild, mark);
    }
    parent.removeChild(mark);
    parent.normalize();
  });

  document.querySelectorAll(`[${BLOCK_HIGHLIGHT_ATTR}="true"]`).forEach((el) => {
    el.removeAttribute(BLOCK_HIGHLIGHT_ATTR);
  });
}

function normalizeText(input: string): string {
  return input.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
}

function buildNormalizedIndexMap(raw: string): { norm: string; map: number[] } {
  let norm = '';
  const map: number[] = [];
  let lastWasSpace = true;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i] === '\u00a0' ? ' ' : raw[i];
    if (/\s/.test(ch)) {
      if (!lastWasSpace) {
        norm += ' ';
        map.push(i);
        lastWasSpace = true;
      }
    } else {
      norm += ch;
      map.push(i);
      lastWasSpace = false;
    }
  }
  if (norm.endsWith(' ')) {
    norm = norm.slice(0, -1);
    map.pop();
  }
  return { norm, map };
}

function isSearchableTextNode(node: Text): boolean {
  const parent = node.parentElement;
  if (!parent) return false;
  if (parent.closest('#siteray-selection-root, #siteray-inspector-root, script, style, noscript, textarea')) {
    return false;
  }
  if (!node.nodeValue || !node.nodeValue.trim()) return false;
  return true;
}

function wrapSingleNodeMatch(node: Text, start: number, end: number): HTMLElement {
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, end);
  const mark = document.createElement('mark');
  mark.setAttribute(HIGHLIGHT_ATTR, 'true');
  range.surroundContents(mark);
  return mark;
}

function highlightInBlock(block: Element, needle: string): HTMLElement | null {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  const nodes: Array<{ node: Text; startOffset: number; endOffset: number }> = [];
  let combinedRaw = '';
  let current = walker.nextNode();
  while (current) {
    const textNode = current as Text;
    if (isSearchableTextNode(textNode)) {
      const val = textNode.nodeValue ?? '';
      nodes.push({ node: textNode, startOffset: combinedRaw.length, endOffset: combinedRaw.length + val.length });
      combinedRaw += val;
    }
    current = walker.nextNode();
  }
  if (!combinedRaw) return null;

  const { norm, map } = buildNormalizedIndexMap(combinedRaw);
  const lowerNorm = norm.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const matchIdx = lowerNorm.indexOf(lowerNeedle);
  if (matchIdx === -1) return null;

  const rawStart = map[matchIdx];
  const rawEndLast = map[matchIdx + lowerNeedle.length - 1];
  if (rawStart === undefined || rawEndLast === undefined) return null;
  const rawEnd = rawEndLast + 1;

  const startEntry = nodes.find((n) => rawStart >= n.startOffset && rawStart < n.endOffset);
  const endEntry = nodes.find((n) => rawEnd > n.startOffset && rawEnd <= n.endOffset);

  if (startEntry && endEntry && startEntry.node === endEntry.node) {
    try {
      return wrapSingleNodeMatch(
        startEntry.node,
        rawStart - startEntry.startOffset,
        rawEnd - startEntry.startOffset
      );
    } catch {
      // fall through to block highlight
    }
  }

  if (startEntry && endEntry) {
    try {
      const range = document.createRange();
      range.setStart(startEntry.node, rawStart - startEntry.startOffset);
      range.setEnd(endEntry.node, rawEnd - endEntry.startOffset);
      const mark = document.createElement('mark');
      mark.setAttribute(HIGHLIGHT_ATTR, 'true');
      const extracted = range.extractContents();
      mark.appendChild(extracted);
      range.insertNode(mark);
      return mark;
    } catch {
      // fall through to block highlight
    }
  }

  block.setAttribute(BLOCK_HIGHLIGHT_ATTR, 'true');
  return block as HTMLElement;
}

export function highlightQuoteOnPage(rawQuote: string): { found: boolean } {
  ensureStyles();
  clearHighlights();

  const quote = normalizeText(rawQuote);
  if (quote.length < 3 || !document.body) {
    return { found: false };
  }

  // Pass 1: exact (case-insensitive) match inside a single visible text node
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const lowerQuote = quote.toLowerCase();
  let current = walker.nextNode();
  while (current) {
    const textNode = current as Text;
    if (isSearchableTextNode(textNode)) {
      const raw = textNode.nodeValue ?? '';
      const { norm, map } = buildNormalizedIndexMap(raw);
      const idx = norm.toLowerCase().indexOf(lowerQuote);
      if (idx !== -1) {
        const start = map[idx];
        const endLast = map[idx + lowerQuote.length - 1];
        if (start !== undefined && endLast !== undefined) {
          try {
            const mark = wrapSingleNodeMatch(textNode, start, endLast + 1);
            mark.scrollIntoView({ behavior: 'smooth', block: 'center' });
            return { found: true };
          } catch {
            // continue to block pass
          }
        }
      }
    }
    current = walker.nextNode();
  }

  // Pass 2: cross-node match inside semantic block elements
  const blocks = document.querySelectorAll('p, li, td, th, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, div, section, article');
  for (const block of Array.from(blocks)) {
    if (block.closest('#siteray-selection-root, #siteray-inspector-root')) continue;
    const text = normalizeText(block.textContent ?? '').toLowerCase();
    if (!text.includes(lowerQuote)) continue;
    // Prefer smallest matching block
    const hasMatchingChild = Array.from(block.children).some((ch) =>
      normalizeText(ch.textContent ?? '').toLowerCase().includes(lowerQuote)
    );
    if (hasMatchingChild) continue;

    const highlighted = highlightInBlock(block, quote);
    if (highlighted) {
      highlighted.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return { found: true };
    }
  }

  // Pass 3: fallback substring of first 4-6 meaningful words
  const words = quote.split(' ').filter((w) => w.length >= 2);
  if (words.length >= 4) {
    const shortNeedle = words.slice(0, 5).join(' ');
    for (const block of Array.from(blocks)) {
      if (block.closest('#siteray-selection-root, #siteray-inspector-root')) continue;
      if (normalizeText(block.textContent ?? '').toLowerCase().includes(shortNeedle.toLowerCase())) {
        const hasMatchingChild = Array.from(block.children).some((ch) =>
          normalizeText(ch.textContent ?? '').toLowerCase().includes(shortNeedle.toLowerCase())
        );
        if (hasMatchingChild) continue;
        const highlighted = highlightInBlock(block, shortNeedle);
        if (highlighted) {
          highlighted.scrollIntoView({ behavior: 'smooth', block: 'center' });
          return { found: true };
        }
      }
    }
  }

  return { found: false };
}
