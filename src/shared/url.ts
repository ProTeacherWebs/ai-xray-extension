const PROTECTED_PROTOCOLS = [
  'chrome:',
  'chrome-extension:',
  'chrome-search:',
  'chrome-untrusted:',
  'devtools:',
  'edge:',
  'about:',
  'view-source:',
  'data:',
  'blob:',
  'javascript:',
];

const PROTECTED_HOSTS = [
  'chrome.google.com',
  'chromewebstore.google.com',
  'addons.mozilla.org',
];

export function getProtectedReason(url?: string | null): string | null {
  if (!url || !url.trim()) {
    return 'Пустая вкладка без адреса';
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return 'Некорректный адрес страницы';
  }

  if (PROTECTED_PROTOCOLS.includes(parsed.protocol)) {
    return 'Системная страница браузера (доступ запрещён Chrome)';
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return 'Неподдерживаемый протокол страницы';
  }

  if (
    PROTECTED_HOSTS.includes(parsed.hostname) &&
    (parsed.hostname === 'chromewebstore.google.com' || parsed.pathname.startsWith('/webstore'))
  ) {
    return 'Магазин расширений Chrome (доступ запрещён)';
  }

  return null;
}

export function isProtectedUrl(url?: string | null): boolean {
  return getProtectedReason(url) !== null;
}

export function getHostname(url?: string | null): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function normalizePageKey(url?: string | null): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    // Keep meaningful path and query, strip trailing slash for non-root paths
    let path = parsed.pathname;
    if (path.length > 1 && path.endsWith('/')) {
      path = path.slice(0, -1);
    }
    return `${parsed.origin}${path}${parsed.search}`;
  } catch {
    return url.trim();
  }
}
