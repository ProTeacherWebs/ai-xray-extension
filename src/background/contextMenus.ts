import { setPendingChatSelection } from '../shared/storage';
import type { SelectionActionType, TranslateLang } from '../shared/types';
import { isProtectedUrl } from '../shared/url';

const ROOT_ID = 'siteray-root';

export function registerContextMenus(): void {
  chrome.contextMenus.removeAll(() => {
    const items: Array<{ id: string; parentId?: string; title: string }> = [
      { id: ROOT_ID, title: 'SiteRay' },
      { id: 'siteray-explain', parentId: ROOT_ID, title: 'Объяснить проще' },
      { id: 'siteray-translate-ru', parentId: ROOT_ID, title: 'Перевести на RU' },
      { id: 'siteray-translate-uz', parentId: ROOT_ID, title: 'Перевести на UZ' },
      { id: 'siteray-translate-en', parentId: ROOT_ID, title: 'Перевести на EN' },
      { id: 'siteray-catch', parentId: ROOT_ID, title: 'Найти подвох' },
      { id: 'siteray-to-chat', parentId: ROOT_ID, title: 'Отправить в чат (Side Panel)' },
    ];

    for (const item of items) {
      chrome.contextMenus.create({
        id: item.id,
        parentId: item.parentId,
        title: item.title,
        contexts: ['selection'],
      });
    }
  });
}

async function ensureContentScriptInjected(tabId: number): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, { type: 'PING' });
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['content.js'],
    });
  }
}

export async function handleContextMenuClick(
  info: chrome.contextMenus.OnClickData,
  tab?: chrome.tabs.Tab
): Promise<void> {
  const selectedText = (info.selectionText ?? '').trim();
  if (!selectedText || !tab?.id || isProtectedUrl(tab.url)) return;

  if (info.menuItemId === 'siteray-to-chat') {
    await setPendingChatSelection({
      text: selectedText,
      sourceUrl: tab.url ?? '',
      timestamp: Date.now(),
    });
    if (chrome.sidePanel?.open && tab.windowId !== undefined) {
      await chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    }
    chrome.runtime
      .sendMessage({
        type: 'PENDING_SELECTION_READY',
        text: selectedText,
        sourceUrl: tab.url ?? '',
      })
      .catch(() => {});
    return;
  }

  let action: Exclude<SelectionActionType, 'to-chat'> | null = null;
  let lang: TranslateLang | undefined;

  switch (info.menuItemId) {
    case 'siteray-explain':
      action = 'explain';
      break;
    case 'siteray-translate-ru':
      action = 'translate';
      lang = 'RU';
      break;
    case 'siteray-translate-uz':
      action = 'translate';
      lang = 'UZ';
      break;
    case 'siteray-translate-en':
      action = 'translate';
      lang = 'EN';
      break;
    case 'siteray-catch':
      action = 'catch';
      break;
    default:
      return;
  }

  try {
    await ensureContentScriptInjected(tab.id);
    await chrome.tabs.sendMessage(tab.id, {
      type: 'CONTEXT_MENU_ACTION',
      action,
      text: selectedText,
      lang,
    });
  } catch {
    // Ignore tabs where content script cannot be injected
  }
}
