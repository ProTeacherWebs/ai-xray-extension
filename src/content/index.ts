import { extractPageContent } from '../shared/contentExtractor';
import type { SelectionActionType, TranslateLang } from '../shared/types';
import { BlockInspectorController } from './blockInspector';
import { highlightQuoteOnPage } from './highlighter';
import { SelectionMenuController } from './selectionMenu';

declare global {
  interface Window {
    __SITERAY_LOADED__?: boolean;
  }
}

if (!window.__SITERAY_LOADED__) {
  window.__SITERAY_LOADED__ = true;

  const selectionMenu = new SelectionMenuController();
  const blockInspector = new BlockInspectorController((active) => {
    selectionMenu.setSuspended(active);
  });

  void selectionMenu.init();

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || typeof message !== 'object') return false;
    const msg = message as Record<string, unknown>;

    switch (msg.type) {
      case 'PING':
        sendResponse({ ok: true });
        return false;

      case 'EXTRACT_PAGE': {
        const page = extractPageContent(document, location.href);
        sendResponse({ ok: true, page });
        return false;
      }

      case 'HIGHLIGHT_QUOTE': {
        const quote = String(msg.quote ?? '');
        const result = highlightQuoteOnPage(quote);
        sendResponse({ ok: true, ...result });
        return false;
      }

      case 'START_INSPECTOR': {
        blockInspector.start(Boolean(msg.captureMotion));
        sendResponse({ ok: true });
        return false;
      }

      case 'STOP_INSPECTOR': {
        blockInspector.stop(false);
        sendResponse({ ok: true });
        return false;
      }

      case 'CONTEXT_MENU_ACTION': {
        const action = msg.action as Exclude<SelectionActionType, 'to-chat'>;
        const text = String(msg.text ?? '');
        const lang = msg.lang as TranslateLang | undefined;
        void selectionMenu.runAction(action, lang, text);
        sendResponse({ ok: true });
        return false;
      }

      default:
        return false;
    }
  });
}
