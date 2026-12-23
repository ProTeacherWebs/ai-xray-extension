import type { ExtractedPage } from '../shared/types';
import { getProtectedReason } from '../shared/url';

/**
 * Resolves the target web tab for Side Panel actions.
 * In Chrome's real Side Panel, the active tab is always the inspected webpage.
 * If sidepanel.html is opened directly inside a browser tab (e.g. pop-out or E2E test),
 * fall back to the most recently active non-extension http/https tab in the current window.
 */
export async function resolveActiveWebTab(): Promise<chrome.tabs.Tab | null> {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const active = tabs.find((t) => t.active);
  if (active && active.url && !active.url.startsWith('chrome-extension://')) {
    return active;
  }

  const webTabs = tabs
    .filter((t) => t.url && !t.url.startsWith('chrome-extension://'))
    .sort((a, b) => (b.lastAccessed ?? 0) - (a.lastAccessed ?? 0));

  return webTabs[0] ?? active ?? null;
}

export async function ensureContentScript(tabId: number): Promise<{ ok: boolean; error?: string }> {
  const res = (await chrome.runtime.sendMessage({
    type: 'ENSURE_CONTENT_SCRIPT',
    tabId,
  })) as { ok?: boolean; error?: string };
  return { ok: Boolean(res?.ok), error: res?.error };
}

export async function extractFromTab(tab: chrome.tabs.Tab): Promise<ExtractedPage> {
  if (!tab.id) throw new Error('Не найдена активная вкладка.');
  const reason = getProtectedReason(tab.url);
  if (reason) throw new Error(reason);

  const ready = await ensureContentScript(tab.id);
  if (!ready.ok) {
    throw new Error(ready.error || 'Не удалось подключиться к странице.');
  }

  const res = (await chrome.tabs.sendMessage(tab.id, { type: 'EXTRACT_PAGE' })) as {
    ok?: boolean;
    page?: ExtractedPage;
    error?: string;
  };
  if (!res?.ok || !res.page) {
    throw new Error(res?.error || 'Не удалось извлечь текст со страницы.');
  }
  return res.page;
}

export async function highlightQuoteInTab(tabId: number, quote: string): Promise<boolean> {
  const ready = await ensureContentScript(tabId);
  if (!ready.ok) return false;
  const res = (await chrome.tabs.sendMessage(tabId, {
    type: 'HIGHLIGHT_QUOTE',
    quote,
  })) as { ok?: boolean; found?: boolean };
  return Boolean(res?.found);
}

export function triggerFileDownload(filename: string, content: string | Blob, mimeType?: string): void {
  const blob =
    content instanceof Blob ? content : new Blob([content], { type: mimeType || 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
