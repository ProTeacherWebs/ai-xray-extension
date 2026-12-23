import {
  getSettings,
  saveLastCapturedBlock,
  setPendingChatSelection,
} from '../shared/storage';
import type {
  BlockCategory,
  BlockRect,
  CapturedBlockData,
  ChatPortIncoming,
  ChatPortOutgoing,
  CmsImportPayload,
  ComparisonResult,
  ComparisonRow,
  ExtractedPage,
  GeneratedBlockResult,
  OpenTabInfo,
  SelectionActionRequest,
  XRayResult,
} from '../shared/types';
import { getHostname, getProtectedReason, isProtectedUrl } from '../shared/url';
import { sanitizeGeneratedBlockHtml } from '../shared/blockSanitizer';
import { captureAndCropBlock } from './capture';
import { importBlockToCms } from './cms';
import { handleContextMenuClick, registerContextMenus } from './contextMenus';
import { testGeminiKey } from './llm/gemini';
import { testGroqKey } from './llm/groq';
import { testOpenAIKey } from './llm/openai';
import {
  buildBlockRecreatePrompt,
  buildChatSystemPrompt,
  buildComparisonPrompt,
  buildDesignPromptInput,
  buildSelectionPrompt,
  buildXRayPrompt,
  extractJsonFromModelText,
  parseCitationsFromResponse,
  stripCitationsMarkerForStreaming,
  VALID_BLOCK_CATEGORIES,
} from './llm/prompts';
import { runTextLLM, runVisionLLM, streamChatLLM } from './llm/router';
import { extractMultipleTabs } from './tabExtractor';

chrome.runtime.onInstalled.addListener(() => {
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
  registerContextMenus();
});

chrome.runtime.onStartup.addListener(() => {
  registerContextMenus();
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  void handleContextMenuClick(info, tab);
});

// Active streaming chat AbortControllers keyed by Port instance
const activeControllers = new WeakMap<chrome.runtime.Port, AbortController>();

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== 'siteray-chat-stream') return;

  port.onMessage.addListener(async (msg: ChatPortOutgoing) => {
    if (msg.type === 'ABORT_CHAT') {
      const existing = activeControllers.get(port);
      if (existing) {
        existing.abort();
        activeControllers.delete(port);
      }
      return;
    }

    if (msg.type === 'START_CHAT') {
      const prev = activeControllers.get(port);
      if (prev) prev.abort();

      const controller = new AbortController();
      activeControllers.set(port, controller);

      const safePost = (payload: ChatPortIncoming) => {
        try {
          port.postMessage(payload);
        } catch {
          // port already disconnected
        }
      };

      try {
        const settings = await getSettings();
        const systemPrompt = buildChatSystemPrompt(msg.pageContent);
        const recentHistory = msg.history.slice(-10);
        const messages = [
          ...recentHistory,
          {
            id: `u_${Date.now()}`,
            role: 'user' as const,
            content: msg.question,
            createdAt: Date.now(),
          },
        ];

        let rawAccum = '';
        let lastEmittedVisible = '';

        const result = await streamChatLLM(
          settings,
          {
            systemPrompt,
            messages,
            signal: controller.signal,
            temperature: 0.25,
          },
          (chunk) => {
            rawAccum += chunk;
            const visible = stripCitationsMarkerForStreaming(rawAccum);
            if (visible.length > lastEmittedVisible.length) {
              const delta = visible.slice(lastEmittedVisible.length);
              lastEmittedVisible = visible;
              safePost({ type: 'DELTA', chunk: delta });
            }
          }
        );

        const parsed = parseCitationsFromResponse(result.text);
        safePost({
          type: 'DONE',
          cleanText: parsed.cleanText,
          citations: parsed.citations,
          provider: result.provider,
          fallbackFrom: result.fallbackFrom,
        });
      } catch (err) {
        if (controller.signal.aborted) {
          safePost({ type: 'ABORTED' });
        } else {
          safePost({
            type: 'ERROR',
            error: err instanceof Error ? err.message : String(err),
          });
        }
      } finally {
        if (activeControllers.get(port) === controller) {
          activeControllers.delete(port);
        }
      }
    }
  });

  port.onDisconnect.addListener(() => {
    const existing = activeControllers.get(port);
    if (existing) {
      existing.abort();
      activeControllers.delete(port);
    }
  });
});

function normalizeCategory(raw: unknown): BlockCategory {
  if (typeof raw === 'string' && VALID_BLOCK_CATEGORIES.includes(raw as BlockCategory)) {
    return raw as BlockCategory;
  }
  return 'custom';
}

async function handleMessage(
  message: Record<string, unknown>,
  sender: chrome.runtime.MessageSender
): Promise<unknown> {
  const type = message.type as string;

  switch (type) {
    case 'SELECTION_ACTION': {
      const req = message as unknown as SelectionActionRequest;
      const settings = await getSettings();
      const lang = req.lang ?? settings.defaultTranslateLang;
      const { systemPrompt, userPrompt } = buildSelectionPrompt(req.action, req.text, lang);
      const res = await runTextLLM(settings, { systemPrompt, userPrompt, temperature: 0.25 });
      return {
        ok: true,
        text: res.text.trim(),
        provider: res.provider,
        fallbackFrom: res.fallbackFrom,
      };
    }

    case 'OPEN_SIDE_PANEL_WITH_SELECTION': {
      const text = String(message.text ?? '').trim();
      const sourceUrl = String(message.sourceUrl ?? sender.tab?.url ?? '');
      if (text) {
        await setPendingChatSelection({ text, sourceUrl, timestamp: Date.now() });
      }
      const windowId = sender.tab?.windowId;
      if (chrome.sidePanel?.open && windowId !== undefined) {
        await chrome.sidePanel.open({ windowId }).catch(() => {});
      }
      chrome.runtime
        .sendMessage({ type: 'PENDING_SELECTION_READY', text, sourceUrl })
        .catch(() => {});
      return { ok: true };
    }

    case 'RUN_XRAY': {
      const page = message.page as ExtractedPage;
      const settings = await getSettings();
      const { systemPrompt, userPrompt } = buildXRayPrompt(page);
      const llmRes = await runTextLLM(settings, {
        systemPrompt,
        userPrompt,
        jsonMode: true,
        temperature: 0.2,
      });
      const parsed = extractJsonFromModelText<{
        summary?: string;
        keyFacts?: Array<{ text: string; quote?: string }>;
        risks?: Array<{ title: string; description: string; severity?: string; quote?: string }>;
      }>(llmRes.text);

      const xray: XRayResult = {
        summary: String(parsed.summary ?? '').trim() || 'Краткая выжимка сформирована.',
        keyFacts: Array.isArray(parsed.keyFacts)
          ? parsed.keyFacts.slice(0, 5).map((f) => ({
              text: String(f.text ?? ''),
              quote: f.quote ? String(f.quote) : undefined,
            }))
          : [],
        risks: Array.isArray(parsed.risks)
          ? parsed.risks.slice(0, 6).map((r) => ({
              title: String(r.title ?? 'Важный нюанс'),
              description: String(r.description ?? ''),
              severity:
                r.severity === 'high' || r.severity === 'medium' || r.severity === 'low'
                  ? r.severity
                  : 'medium',
              quote: r.quote ? String(r.quote) : undefined,
            }))
          : [],
        provider: llmRes.provider,
        fallbackFrom: llmRes.fallbackFrom,
        generatedAt: Date.now(),
      };
      return { ok: true, xray };
    }

    case 'GET_OPEN_TABS': {
      const tabs = await chrome.tabs.query({ currentWindow: true });
      const mapped: OpenTabInfo[] = tabs
        .filter((t): t is chrome.tabs.Tab & { id: number } => typeof t.id === 'number')
        .map((t) => {
          const reason = getProtectedReason(t.url);
          return {
            id: t.id,
            windowId: t.windowId,
            title: t.title || t.url || 'Без названия',
            url: t.url || '',
            domain: getHostname(t.url),
            favIconUrl: t.favIconUrl,
            active: Boolean(t.active),
            isProtected: reason !== null,
            protectedReason: reason ?? undefined,
          };
        });
      return { ok: true, tabs: mapped };
    }

    case 'ACTIVATE_TAB': {
      const tabId = Number(message.tabId);
      if (!Number.isFinite(tabId)) {
        return { ok: false, error: 'Некорректный ID вкладки.' };
      }
      await chrome.tabs.update(tabId, { active: true });
      return { ok: true };
    }

    case 'COMPARE_TABS': {
      const tabIds = Array.isArray(message.tabIds) ? (message.tabIds as number[]) : [];
      const goal = typeof message.goal === 'string' ? message.goal.trim() : '';
      if (tabIds.length < 2 || tabIds.length > 5) {
        throw new Error('Выберите от 2 до 5 вкладок для сравнения.');
      }

      const tabMeta = await Promise.all(
        tabIds.map(async (id) => {
          const tab = await chrome.tabs.get(id);
          return {
            tabId: id,
            title: tab.title || getHostname(tab.url) || 'Вкладка',
            domain: getHostname(tab.url),
            url: tab.url || '',
            favIconUrl: tab.favIconUrl,
          };
        })
      );

      const extracted = await extractMultipleTabs(tabIds);
      if (extracted.succeeded.length < 2) {
        throw new Error(
          `Удалось прочитать меньше 2 вкладок (ошибок: ${extracted.failed.length}). Проверьте, что страницы не защищены браузером.`
        );
      }

      const settings = await getSettings();
      const { systemPrompt, userPrompt } = buildComparisonPrompt(extracted.succeeded, goal);
      const llmRes = await runTextLLM(settings, {
        systemPrompt,
        userPrompt,
        jsonMode: true,
        temperature: 0.2,
      });

      const parsed = extractJsonFromModelText<{
        title?: string;
        rows?: Array<{
          criterion?: string;
          category?: ComparisonRow['category'];
          values?: string[];
          bestTabIndex?: number | null;
        }>;
        verdict?: {
          winnerTabIndex?: number | null;
          winnerLabel?: string;
          summary?: string;
          reasoning?: string[];
        };
      }>(llmRes.text);

      const succeededUrls = new Set(extracted.succeeded.map((p) => p.url));
      const matchedTabs = tabMeta.filter((m) => succeededUrls.has(m.url));
      const finalTabs = matchedTabs.length === extracted.succeeded.length ? matchedTabs : tabMeta.slice(0, extracted.succeeded.length);

      const validCategories: ComparisonRow['category'][] = ['price', 'specs', 'pros', 'cons', 'nuances'];
      const comparison: ComparisonResult = {
        title: String(parsed.title ?? 'Сравнение вкладок'),
        goal: goal || undefined,
        tabs: finalTabs,
        rows: Array.isArray(parsed.rows)
          ? parsed.rows.map((r) => {
              const vals = Array.isArray(r.values) ? r.values.map((v) => String(v ?? '')) : [];
              while (vals.length < finalTabs.length) vals.push('Нет данных');
              const bestIdx =
                typeof r.bestTabIndex === 'number' && r.bestTabIndex >= 0 && r.bestTabIndex < finalTabs.length
                  ? r.bestTabIndex
                  : null;
              return {
                criterion: String(r.criterion ?? 'Параметр'),
                category: validCategories.includes(r.category as ComparisonRow['category'])
                  ? (r.category as ComparisonRow['category'])
                  : 'specs',
                values: vals.slice(0, finalTabs.length),
                bestTabIndex: bestIdx,
              };
            })
          : [],
        verdict: {
          winnerTabIndex:
            typeof parsed.verdict?.winnerTabIndex === 'number' &&
            parsed.verdict.winnerTabIndex >= 0 &&
            parsed.verdict.winnerTabIndex < finalTabs.length
              ? parsed.verdict.winnerTabIndex
              : null,
          winnerLabel: String(parsed.verdict?.winnerLabel ?? ''),
          summary: String(parsed.verdict?.summary ?? ''),
          reasoning: Array.isArray(parsed.verdict?.reasoning)
            ? parsed.verdict.reasoning.map((s) => String(s))
            : [],
        },
        provider: llmRes.provider,
        fallbackFrom: llmRes.fallbackFrom,
        generatedAt: Date.now(),
      };

      return { ok: true, comparison, failedTabs: extracted.failed };
    }

    case 'CAPTURE_BLOCK_SCREENSHOT': {
      const rect = message.rect as BlockRect;
      const captureMotion = Boolean(message.captureMotion);
      let windowId = sender.tab?.windowId;
      if (windowId === undefined) {
        const currentWin = await chrome.windows.getCurrent();
        windowId = currentWin.id;
      }
      if (windowId === undefined) {
        throw new Error('Не удалось определить окно браузера для скриншота.');
      }
      const screenshots = await captureAndCropBlock(windowId, rect, captureMotion);
      return { ok: true, screenshots };
    }

    case 'BLOCK_CAPTURED_FROM_PAGE': {
      const block = message.block as CapturedBlockData;
      await saveLastCapturedBlock(block);
      chrome.runtime.sendMessage({ type: 'BLOCK_CAPTURED', block }).catch(() => {});
      return { ok: true };
    }

    case 'INSPECTOR_CANCELLED': {
      chrome.runtime.sendMessage({ type: 'INSPECTOR_STOPPED' }).catch(() => {});
      return { ok: true };
    }

    case 'GENERATE_BLOCK_CODE': {
      const capture = message.capture as CapturedBlockData;
      const settings = await getSettings();
      const { systemPrompt, userPrompt } = buildBlockRecreatePrompt(capture);

      // STRICT Gemini Vision ONLY (no fallback to Groq or text-only)
      const visionRes = await runVisionLLM(settings, {
        systemPrompt,
        userPrompt,
        imagesBase64: capture.screenshots,
        jsonMode: true,
        temperature: 0.2,
      });

      const parsed = extractJsonFromModelText<{
        name?: string;
        category?: string;
        html?: string;
        fields?: { ru?: Record<string, string>; uz?: Record<string, string> };
      }>(visionRes.text);

      const safeHtml = sanitizeGeneratedBlockHtml(String(parsed.html ?? ''));
      if (!safeHtml) {
        throw new Error('Gemini Vision не вернул HTML-код блока. Повторите попытку.');
      }

      const block: GeneratedBlockResult = {
        name: String(parsed.name ?? `${capture.tagName.toUpperCase()} блок`).trim(),
        category: normalizeCategory(parsed.category),
        html: safeHtml,
        fields: {
          ru: parsed.fields?.ru && typeof parsed.fields.ru === 'object' ? parsed.fields.ru : {},
          uz: parsed.fields?.uz && typeof parsed.fields.uz === 'object' ? parsed.fields.uz : {},
        },
        generatedAt: Date.now(),
      };
      return { ok: true, block };
    }

    case 'GENERATE_DESIGN_PROMPT': {
      const capture = message.capture as CapturedBlockData;
      const settings = await getSettings();
      const { systemPrompt, userPrompt } = buildDesignPromptInput(capture);

      // STRICT Gemini Vision ONLY
      const visionRes = await runVisionLLM(settings, {
        systemPrompt,
        userPrompt,
        imagesBase64: capture.screenshots,
        jsonMode: false,
        temperature: 0.3,
      });

      return { ok: true, designPrompt: visionRes.text.trim() };
    }

    case 'SEND_BLOCK_TO_CMS': {
      const payload = message.payload as CmsImportPayload;
      const settings = await getSettings();
      return await importBlockToCms(settings, payload);
    }

    case 'TEST_PROVIDER_KEY': {
      const provider = message.provider as 'gemini' | 'openai' | 'groq';
      const apiKey = String(message.apiKey ?? '');
      const settings = await getSettings();
      if (provider === 'gemini') {
        const model = (message.model as typeof settings.geminiModel) || settings.geminiModel;
        return await testGeminiKey({
          apiKey,
          model,
          baseUrl: settings.customApiBaseUrls.gemini,
        });
      }
      if (provider === 'openai') {
        const model = (message.model as typeof settings.openaiModel) || settings.openaiModel;
        return await testOpenAIKey({
          apiKey,
          model,
          baseUrl: settings.customApiBaseUrls.openai,
        });
      }
      const model = (message.model as typeof settings.groqModel) || settings.groqModel;
      return await testGroqKey({
        apiKey,
        model,
        baseUrl: settings.customApiBaseUrls.groq,
      });
    }

    case 'ENSURE_CONTENT_SCRIPT': {
      const tabId = Number(message.tabId);
      const tab = await chrome.tabs.get(tabId);
      if (isProtectedUrl(tab.url)) {
        return { ok: false, error: getProtectedReason(tab.url) ?? 'Защищённая страница' };
      }
      try {
        await chrome.tabs.sendMessage(tabId, { type: 'PING' });
      } catch {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ['content.js'],
        });
      }
      return { ok: true };
    }

    default:
      return { ok: false, error: `Неизвестная команда: ${type}` };
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;
  const type = (message as { type?: string }).type;
  // Ignore broadcast messages intended for Side Panel / Content Script
  if (
    type === 'PENDING_SELECTION_READY' ||
    type === 'BLOCK_CAPTURED' ||
    type === 'INSPECTOR_STOPPED' ||
    type === 'PING' ||
    type === 'EXTRACT_PAGE' ||
    type === 'HIGHLIGHT_QUOTE' ||
    type === 'START_INSPECTOR' ||
    type === 'STOP_INSPECTOR' ||
    type === 'CONTEXT_MENU_ACTION'
  ) {
    return false;
  }

  handleMessage(message as Record<string, unknown>, sender)
    .then((result) => sendResponse(result))
    .catch((err) => {
      sendResponse({
        ok: false,
        error: err instanceof Error ? err.message : String(err),
      });
    });

  return true; // keep channel open for async response
});
