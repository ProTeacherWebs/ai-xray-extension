import { getSettings, isDomainEnabled, SETTINGS_KEY } from '../shared/storage';
import {
  formatProviderName,
  type ExtensionSettings,
  type LLMProvider,
  type SelectionActionResponse,
  type SelectionActionType,
  type TranslateLang,
} from '../shared/types';
import { getHostname } from '../shared/url';

const HOST_ID = 'siteray-selection-root';

const SHADOW_CSS = `
  :host {
    all: initial;
    position: fixed;
    top: 0;
    left: 0;
    width: 0;
    height: 0;
    z-index: 2147483646;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    color: #18181b;
  }

  * {
    box-sizing: border-box;
    font-family: inherit;
  }

  .sr-bar {
    position: fixed;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 4px;
    background: #18181b;
    color: #f4f4f5;
    border: 1px solid #323640;
    border-radius: 10px;
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.28);
    white-space: nowrap;
    user-select: none;
  }

  .sr-bar.light {
    background: #ffffff;
    color: #18181b;
    border-color: #dcd8ce;
    box-shadow: 0 10px 26px rgba(24, 24, 27, 0.14);
  }

  .sr-btn {
    appearance: none;
    border: none;
    background: transparent;
    color: inherit;
    font-size: 12px;
    font-weight: 500;
    line-height: 1;
    padding: 7px 9px;
    border-radius: 7px;
    cursor: pointer;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .sr-btn:hover {
    background: rgba(255, 255, 255, 0.12);
  }

  .sr-bar.light .sr-btn:hover,
  .sr-popover.light .sr-btn:hover {
    background: #f1efe8;
  }

  .sr-btn:focus-visible {
    outline: 2px solid #e86f52;
    outline-offset: 1px;
  }

  .sr-btn.accent {
    background: #c84b31;
    color: #ffffff;
  }

  .sr-btn.accent:hover {
    background: #b03d25;
  }

  .sr-sep {
    width: 1px;
    height: 18px;
    background: rgba(255, 255, 255, 0.14);
    margin: 0 2px;
  }

  .sr-bar.light .sr-sep {
    background: #e5e2d9;
  }

  .sr-popover {
    position: fixed;
    width: 340px;
    max-width: calc(100vw - 24px);
    max-height: 360px;
    display: flex;
    flex-direction: column;
    background: #18181b;
    color: #f4f4f5;
    border: 1px solid #323640;
    border-radius: 12px;
    box-shadow: 0 18px 42px rgba(0, 0, 0, 0.36);
    overflow: hidden;
  }

  .sr-popover.light {
    background: #ffffff;
    color: #18181b;
    border-color: #dcd8ce;
    box-shadow: 0 16px 38px rgba(24, 24, 27, 0.18);
  }

  .sr-pop-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 12px;
    border-bottom: 1px solid #2b2f38;
    font-size: 12px;
    font-weight: 600;
  }

  .sr-popover.light .sr-pop-head {
    border-bottom-color: #ece9e0;
  }

  .sr-langs {
    display: inline-flex;
    gap: 2px;
    padding: 2px;
    background: rgba(255, 255, 255, 0.08);
    border-radius: 6px;
  }

  .sr-popover.light .sr-langs {
    background: #f1efe8;
  }

  .sr-lang-btn {
    appearance: none;
    border: none;
    background: transparent;
    color: inherit;
    font-size: 11px;
    font-weight: 600;
    padding: 3px 6px;
    border-radius: 4px;
    cursor: pointer;
    opacity: 0.72;
  }

  .sr-lang-btn.active {
    background: #c84b31;
    color: #fff;
    opacity: 1;
  }

  .sr-close {
    appearance: none;
    border: none;
    background: transparent;
    color: inherit;
    font-size: 16px;
    line-height: 1;
    width: 24px;
    height: 24px;
    border-radius: 6px;
    cursor: pointer;
    opacity: 0.7;
  }

  .sr-close:hover {
    opacity: 1;
    background: rgba(128, 128, 128, 0.18);
  }

  .sr-pop-body {
    padding: 12px;
    font-size: 13px;
    line-height: 1.5;
    overflow-y: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .sr-pop-quote {
    margin-bottom: 8px;
    padding: 6px 9px;
    border-left: 2px solid #c84b31;
    font-size: 12px;
    opacity: 0.8;
    max-height: 54px;
    overflow: hidden;
  }

  .sr-error {
    color: #ef4444;
    font-size: 12.5px;
  }

  .sr-popover.light .sr-error {
    color: #b91c1c;
  }

  .sr-meta {
    margin-top: 8px;
    font-size: 11px;
    opacity: 0.65;
  }

  .sr-pop-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    border-top: 1px solid #2b2f38;
  }

  .sr-popover.light .sr-pop-foot {
    border-top-color: #ece9e0;
  }

  .sr-foot-actions {
    display: inline-flex;
    gap: 6px;
  }
`;

const ACTION_LABELS: Record<Exclude<SelectionActionType, 'to-chat'>, string> = {
  explain: 'Объяснение проще',
  translate: 'Перевод',
  catch: 'Поиск подвоха',
};

function clampCoord(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export class SelectionMenuController {
  private host: HTMLDivElement | null = null;
  private shadow: ShadowRoot | null = null;
  private barEl: HTMLDivElement | null = null;
  private popoverEl: HTMLDivElement | null = null;
  private settings: ExtensionSettings | null = null;
  private currentText = '';
  private currentLang: TranslateLang = 'RU';
  private lastAnchorRect: { left: number; top: number; bottom: number; right: number } | null = null;
  private suspended = false;
  private activeRequestId = 0;

  async init(): Promise<void> {
    this.settings = await getSettings();
    this.currentLang = this.settings.defaultTranslateLang;

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[SETTINGS_KEY]) {
        void getSettings().then((next) => {
          this.settings = next;
          this.currentLang = next.defaultTranslateLang;
          if (!this.isEnabledForCurrentPage()) {
            this.hideAll();
          }
        });
      }
    });

    document.addEventListener('mouseup', this.handleMouseUp, true);
    document.addEventListener('keyup', this.handleKeyUp, true);
    document.addEventListener('mousedown', this.handleOutsideMouseDown, true);
    document.addEventListener('keydown', this.handleEscapeKey, true);
  }

  setSuspended(suspended: boolean): void {
    this.suspended = suspended;
    if (suspended) {
      this.hideAll();
    }
  }

  private isEnabledForCurrentPage(): boolean {
    if (this.suspended) return false;
    if (!this.settings) return true;
    return isDomainEnabled(this.settings, getHostname(location.href));
  }

  private ensureShadow(): ShadowRoot {
    if (this.shadow && this.host?.isConnected) return this.shadow;
    const host = document.createElement('div');
    host.id = HOST_ID;
    host.setAttribute('data-siteray-ui', 'selection');
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = SHADOW_CSS;
    shadow.appendChild(style);
    document.documentElement.appendChild(host);
    this.host = host;
    this.shadow = shadow;
    return shadow;
  }

  private isLightTheme(): boolean {
    return this.settings?.theme !== 'dark';
  }

  private handleMouseUp = (e: MouseEvent): void => {
    if (this.host && e.composedPath().includes(this.host)) return;
    if (!this.isEnabledForCurrentPage()) return;

    window.setTimeout(() => {
      const sel = window.getSelection();
      const text = (sel?.toString() ?? '').trim();
      if (!sel || text.length < 2 || sel.rangeCount === 0) {
        return;
      }
      const range = sel.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      this.currentText = text;
      this.lastAnchorRect = {
        left: rect.left,
        top: rect.top,
        bottom: rect.bottom,
        right: rect.right,
      };
      this.showBar(this.lastAnchorRect);
    }, 10);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    if (e.key === 'Shift' || e.key.startsWith('Arrow')) {
      if (!this.isEnabledForCurrentPage()) return;
      const sel = window.getSelection();
      const text = (sel?.toString() ?? '').trim();
      if (sel && text.length >= 2 && sel.rangeCount > 0) {
        const rect = sel.getRangeAt(0).getBoundingClientRect();
        if (rect.width > 0 || rect.height > 0) {
          this.currentText = text;
          this.lastAnchorRect = {
            left: rect.left,
            top: rect.top,
            bottom: rect.bottom,
            right: rect.right,
          };
          this.showBar(this.lastAnchorRect);
        }
      }
    }
  };

  private handleOutsideMouseDown = (e: MouseEvent): void => {
    if (!this.host) return;
    if (e.composedPath().includes(this.host)) return;
    // Allow drag selection to rebuild bar on mouseup
    this.hideAll();
  };

  private handleEscapeKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && (this.barEl || this.popoverEl)) {
      this.hideAll();
    }
  };

  private showBar(anchor: { left: number; top: number; bottom: number; right: number }): void {
    const shadow = this.ensureShadow();
    this.removeBar();
    this.removePopover();

    const bar = document.createElement('div');
    bar.className = `sr-bar${this.isLightTheme() ? ' light' : ''}`;
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Действия SiteRay для выделенного текста');

    const explainBtn = this.makeButton('Объяснить проще', () => this.runAction('explain'));
    const translateBtn = this.makeButton(`Перевести (${this.currentLang})`, () =>
      this.runAction('translate', this.currentLang)
    );
    const catchBtn = this.makeButton('Найти подвох', () => this.runAction('catch'));
    const sep = document.createElement('span');
    sep.className = 'sr-sep';
    const chatBtn = this.makeButton('В чат', () => this.sendToChat(), true);

    bar.append(explainBtn, translateBtn, catchBtn, sep, chatBtn);
    shadow.appendChild(bar);

    const barRect = bar.getBoundingClientRect();
    const preferredTop = anchor.top - barRect.height - 8;
    const top = preferredTop >= 8 ? preferredTop : clampCoord(anchor.bottom + 8, 8, window.innerHeight - barRect.height - 8);
    const left = clampCoord(anchor.left, 8, Math.max(8, window.innerWidth - barRect.width - 8));

    bar.style.top = `${Math.round(top)}px`;
    bar.style.left = `${Math.round(left)}px`;
    this.barEl = bar;
  }

  private makeButton(label: string, onClick: () => void, accent = false): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `sr-btn${accent ? ' accent' : ''}`;
    btn.textContent = label;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  private sendToChat(): void {
    const text = this.currentText.trim();
    if (!text) return;
    chrome.runtime
      .sendMessage({
        type: 'OPEN_SIDE_PANEL_WITH_SELECTION',
        text,
        sourceUrl: location.href,
      })
      .catch(() => {});
    this.hideAll();
  }

  async runAction(
    action: Exclude<SelectionActionType, 'to-chat'>,
    lang?: TranslateLang,
    explicitText?: string
  ): Promise<void> {
    const text = (explicitText ?? this.currentText).trim();
    if (!text) return;
    this.currentText = text;
    if (lang) this.currentLang = lang;

    const reqId = ++this.activeRequestId;
    this.removeBar();
    const anchor = this.lastAnchorRect ?? {
      left: Math.max(24, Math.round(window.innerWidth / 2 - 170)),
      top: 40,
      bottom: 80,
      right: Math.round(window.innerWidth / 2 + 170),
    };

    const bodyEl = this.showPopover(action, anchor, { loading: true });

    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'SELECTION_ACTION',
        action,
        text,
        lang: action === 'translate' ? this.currentLang : undefined,
        pageUrl: location.href,
      })) as SelectionActionResponse;

      if (reqId !== this.activeRequestId) return;

      if (!res?.ok || !res.text) {
        this.renderPopoverError(bodyEl, res?.error || 'Не удалось получить ответ от AI.', () => {
          void this.runAction(action, this.currentLang, text);
        });
        return;
      }

      this.renderPopoverContent(bodyEl, text, res.text, res.provider, res.fallbackFrom);
    } catch (err) {
      if (reqId !== this.activeRequestId) return;
      this.renderPopoverError(
        bodyEl,
        err instanceof Error ? err.message : 'Ошибка связи с расширением.',
        () => {
          void this.runAction(action, this.currentLang, text);
        }
      );
    }
  }

  private showPopover(
    action: Exclude<SelectionActionType, 'to-chat'>,
    anchor: { left: number; top: number; bottom: number; right: number },
    options: { loading?: boolean }
  ): HTMLDivElement {
    const shadow = this.ensureShadow();
    this.removePopover();

    const pop = document.createElement('div');
    pop.className = `sr-popover${this.isLightTheme() ? ' light' : ''}`;
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', ACTION_LABELS[action]);

    const head = document.createElement('div');
    head.className = 'sr-pop-head';

    const title = document.createElement('span');
    title.textContent = ACTION_LABELS[action];
    head.appendChild(title);

    if (action === 'translate') {
      const langWrap = document.createElement('div');
      langWrap.className = 'sr-langs';
      (['RU', 'UZ', 'EN'] as TranslateLang[]).forEach((code) => {
        const lBtn = document.createElement('button');
        lBtn.type = 'button';
        lBtn.className = `sr-lang-btn${this.currentLang === code ? ' active' : ''}`;
        lBtn.textContent = code;
        lBtn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          void this.runAction('translate', code, this.currentText);
        });
        langWrap.appendChild(lBtn);
      });
      head.appendChild(langWrap);
    }

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'sr-close';
    closeBtn.setAttribute('aria-label', 'Закрыть окно');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.hideAll();
    });
    head.appendChild(closeBtn);

    const body = document.createElement('div');
    body.className = 'sr-pop-body';
    if (options.loading) {
      body.textContent = 'Анализирую выделенный фрагмент...';
    }

    const foot = document.createElement('div');
    foot.className = 'sr-pop-foot';

    const copyBtn = this.makeButton('Копировать', () => {
      const resultNode = body.querySelector('[data-sr-answer="true"]');
      const toCopy = (resultNode?.textContent ?? body.textContent ?? '').trim();
      if (!toCopy) return;
      navigator.clipboard?.writeText(toCopy).catch(() => {});
      const prev = copyBtn.textContent;
      copyBtn.textContent = 'Скопировано';
      window.setTimeout(() => {
        copyBtn.textContent = prev;
      }, 1400);
    });

    const openPanelBtn = this.makeButton('Открыть в боковой панели', () => this.sendToChat(), true);
    const actionsWrap = document.createElement('div');
    actionsWrap.className = 'sr-foot-actions';
    actionsWrap.append(copyBtn, openPanelBtn);
    foot.appendChild(actionsWrap);

    pop.append(head, body, foot);
    shadow.appendChild(pop);

    const popW = 340;
    const estH = 220;
    const left = clampCoord(anchor.left, 12, Math.max(12, window.innerWidth - popW - 12));
    const belowTop = anchor.bottom + 10;
    const top =
      belowTop + estH <= window.innerHeight - 12
        ? belowTop
        : clampCoord(anchor.top - estH - 10, 12, Math.max(12, window.innerHeight - estH - 12));

    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;
    this.popoverEl = pop;
    return body;
  }

  private renderPopoverContent(
    body: HTMLDivElement,
    quote: string,
    answer: string,
    provider?: string,
    fallbackFrom?: string
  ): void {
    body.innerHTML = '';

    const quoteBox = document.createElement('div');
    quoteBox.className = 'sr-pop-quote';
    quoteBox.textContent = quote.length > 140 ? `${quote.slice(0, 140)}...` : quote;
    body.appendChild(quoteBox);

    const ans = document.createElement('div');
    ans.setAttribute('data-sr-answer', 'true');
    ans.textContent = answer;
    body.appendChild(ans);

    if (provider) {
      const meta = document.createElement('div');
      meta.className = 'sr-meta';
      const provName = formatProviderName(provider as LLMProvider);
      meta.textContent = fallbackFrom
        ? `Ответ: ${provName} (авто-переключение с ${formatProviderName(fallbackFrom as LLMProvider)})`
        : `Ответ: ${provName}`;
      body.appendChild(meta);
    }
  }

  private renderPopoverError(body: HTMLDivElement, message: string, onRetry: () => void): void {
    body.innerHTML = '';
    const err = document.createElement('div');
    err.className = 'sr-error';
    err.textContent = message;
    body.appendChild(err);

    const retry = this.makeButton('Повторить', onRetry, true);
    retry.style.marginTop = '10px';
    body.appendChild(retry);
  }

  private removeBar(): void {
    if (this.barEl) {
      this.barEl.remove();
      this.barEl = null;
    }
  }

  private removePopover(): void {
    if (this.popoverEl) {
      this.popoverEl.remove();
      this.popoverEl = null;
    }
  }

  hideAll(): void {
    this.activeRequestId++;
    this.removeBar();
    this.removePopover();
  }
}
