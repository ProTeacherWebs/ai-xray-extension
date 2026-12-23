const DANGEROUS_SCRIPT_PATTERNS = [
  /document\.cookie/i,
  /window\.top\b/i,
  /parent\.postMessage/i,
  /window\.parent\b/i,
  /localStorage/i,
  /sessionStorage/i,
  /indexedDB/i,
  /chrome\./i,
  /eval\s*\(/i,
  /new\s+Function\s*\(/i,
];

/**
 * Sanitizes generated CMS block HTML while PRESERVING safe inline <script>
 * (e.g. IntersectionObserver reveals, working tabs/filters/accordions, 3D tilt hover).
 */
export function sanitizeGeneratedBlockHtml(html: string): string {
  if (!html) return '';

  let cleaned = html;

  // Strip iframe, object, embed tags
  cleaned = cleaned.replace(/<\s*(iframe|object|embed)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
  cleaned = cleaned.replace(/<\s*(iframe|object|embed)\b[^>]*\/?>/gi, '');

  // Strip external <script src="..."> tags (keep safe inline scripts)
  cleaned = cleaned.replace(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi, (_match, attrs: string, code: string) => {
    if (/\bsrc\s*=/i.test(attrs)) {
      return '';
    }
    for (const pattern of DANGEROUS_SCRIPT_PATTERNS) {
      if (pattern.test(code)) {
        return `<!-- inline script blocked by sanitizer: ${pattern.source} -->`;
      }
    }
    return `<script>${code}</script>`;
  });

  // Remove inline event handler attributes (onclick=..., onerror=...)
  cleaned = cleaned.replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');

  // Neutralize javascript: URLs in href/src
  cleaned = cleaned.replace(/\b(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1=$2#$2');

  // Ensure all <img> tags carry referrerpolicy="no-referrer"
  cleaned = cleaned.replace(/<img\b([^>]*)>/gi, (full, attrs: string) => {
    if (/\breferrerpolicy\s*=/i.test(attrs)) {
      return full;
    }
    const selfClosing = attrs.trimEnd().endsWith('/');
    const core = selfClosing ? attrs.trimEnd().slice(0, -1).trimEnd() : attrs;
    return `<img${core} referrerpolicy="no-referrer"${selfClosing ? ' /' : ''}>`;
  });

  return cleaned.trim();
}
