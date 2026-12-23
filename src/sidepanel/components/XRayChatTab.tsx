import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, FileSearch, Highlighter, Loader2, Send, Square, Trash2 } from 'lucide-react';
import { getPageState, savePageState } from '../../shared/storage';
import {
  formatProviderName,
  type ChatMessage,
  type ChatPortIncoming,
  type ExtractedPage,
  type PendingChatSelection,
  type XRayResult,
} from '../../shared/types';
import { getProtectedReason } from '../../shared/url';
import { extractFromTab, highlightQuoteInTab } from '../helpers';

interface XRayChatTabProps {
  activeTab: chrome.tabs.Tab | null;
  pendingSelection: PendingChatSelection | null;
  onConsumePendingSelection: () => void;
}

const SEVERITY_STYLES: Record<'high' | 'medium' | 'low', { bg: string; ink: string; label: string }> = {
  high: { bg: 'var(--bad-bg)', ink: 'var(--bad-ink)', label: 'Высокий' },
  medium: { bg: 'var(--warn-bg)', ink: 'var(--warn-ink)', label: 'Средний' },
  low: { bg: 'var(--good-bg)', ink: 'var(--good-ink)', label: 'Низкий' },
};

export function XRayChatTab({
  activeTab,
  pendingSelection,
  onConsumePendingSelection,
}: XRayChatTabProps) {
  const [xray, setXray] = useState<XRayResult | null>(null);
  const [xrayLoading, setXrayLoading] = useState(false);
  const [xrayError, setXrayError] = useState<string | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamDraft, setStreamDraft] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [highlightNote, setHighlightNote] = useState<string | null>(null);

  const pageCacheRef = useRef<{ url: string; data: ExtractedPage } | null>(null);
  const portRef = useRef<chrome.runtime.Port | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const tabUrl = activeTab?.url ?? '';
  const protectedReason = getProtectedReason(tabUrl);

  // Load saved X-Ray and chat history when active URL changes
  useEffect(() => {
    let cancelled = false;
    setXrayError(null);
    setChatError(null);
    setHighlightNote(null);

    if (!tabUrl || protectedReason) {
      setXray(null);
      setMessages([]);
      return;
    }

    void getPageState(tabUrl).then((stored) => {
      if (cancelled) return;
      setXray(stored?.xray ?? null);
      setMessages(stored?.messages ?? []);
    });

    return () => {
      cancelled = true;
    };
  }, [tabUrl, protectedReason]);

  // Accept selected quote transferred from floating menu or context menu
  useEffect(() => {
    if (!pendingSelection?.text) return;
    setInput((prev) => {
      const prefix = prev.trim() ? `${prev.trim()}\n\n` : '';
      return `${prefix}Поясни этот фрагмент: "${pendingSelection.text}"`;
    });
    onConsumePendingSelection();
  }, [pendingSelection, onConsumePendingSelection]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, streamDraft]);

  useEffect(() => {
    return () => {
      portRef.current?.disconnect();
    };
  }, []);

  const persistState = async (nextXray: XRayResult | null, nextMessages: ChatMessage[]) => {
    if (!tabUrl || protectedReason) return;
    await savePageState({
      url: tabUrl,
      title: activeTab?.title ?? '',
      xray: nextXray ?? undefined,
      messages: nextMessages,
      updatedAt: Date.now(),
    });
  };

  const getExtractedPage = async (): Promise<ExtractedPage> => {
    if (!activeTab) throw new Error('Активная вкладка не найдена.');
    if (pageCacheRef.current && pageCacheRef.current.url === tabUrl) {
      return pageCacheRef.current.data;
    }
    const page = await extractFromTab(activeTab);
    pageCacheRef.current = { url: tabUrl, data: page };
    return page;
  };

  const handleRunXRay = async () => {
    setXrayLoading(true);
    setXrayError(null);
    try {
      const page = await getExtractedPage();
      const res = (await chrome.runtime.sendMessage({
        type: 'RUN_XRAY',
        page,
      })) as { ok?: boolean; xray?: XRayResult; error?: string };

      if (!res?.ok || !res.xray) {
        throw new Error(res?.error || 'Не удалось выполнить рентген страницы.');
      }
      setXray(res.xray);
      await persistState(res.xray, messages);
    } catch (err) {
      setXrayError(err instanceof Error ? err.message : String(err));
    } finally {
      setXrayLoading(false);
    }
  };

  const handleHighlight = async (quote: string) => {
    if (!activeTab?.id) return;
    const found = await highlightQuoteInTab(activeTab.id, quote);
    setHighlightNote(
      found ? 'Цитата найдена и подсвечена на странице.' : 'Точное совпадение цитаты не найдено на странице.'
    );
    window.setTimeout(() => setHighlightNote(null), 2600);
  };

  const handleStopStream = () => {
    if (portRef.current) {
      try {
        portRef.current.postMessage({ type: 'ABORT_CHAT' });
      } catch {
        // ignore
      }
      portRef.current.disconnect();
      portRef.current = null;
    }
    if (streamDraft.trim()) {
      const partialMsg: ChatMessage = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: streamDraft.trim(),
        createdAt: Date.now(),
      };
      const updated = [...messages, partialMsg];
      setMessages(updated);
      void persistState(xray, updated);
    }
    setStreamDraft('');
    setStreaming(false);
  };

  const handleSendChat = async () => {
    const question = input.trim();
    if (!question || streaming || !activeTab) return;

    setChatError(null);
    setInput('');

    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: question,
      createdAt: Date.now(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setStreaming(true);
    setStreamDraft('');

    try {
      const page = await getExtractedPage();
      const port = chrome.runtime.connect({ name: 'siteray-chat-stream' });
      portRef.current = port;

      let localDraft = '';

      port.onMessage.addListener((msg: ChatPortIncoming) => {
        if (msg.type === 'DELTA') {
          localDraft += msg.chunk;
          setStreamDraft(localDraft);
        } else if (msg.type === 'DONE') {
          const assistantMsg: ChatMessage = {
            id: `a_${Date.now()}`,
            role: 'assistant',
            content: msg.cleanText || localDraft.trim(),
            citations: msg.citations,
            provider: msg.provider,
            fallbackFrom: msg.fallbackFrom,
            createdAt: Date.now(),
          };
          const updated = [...nextHistory, assistantMsg];
          setMessages(updated);
          setStreamDraft('');
          setStreaming(false);
          void persistState(xray, updated);
          port.disconnect();
          portRef.current = null;
        } else if (msg.type === 'ABORTED') {
          setStreaming(false);
          setStreamDraft('');
          port.disconnect();
          portRef.current = null;
        } else if (msg.type === 'ERROR') {
          setChatError(msg.error);
          setStreaming(false);
          setStreamDraft('');
          port.disconnect();
          portRef.current = null;
        }
      });

      port.postMessage({
        type: 'START_CHAT',
        pageUrl: tabUrl,
        pageContent: page,
        history: messages,
        question,
      });
    } catch (err) {
      setChatError(err instanceof Error ? err.message : String(err));
      setStreaming(false);
    }
  };

  const handleClearChat = async () => {
    setMessages([]);
    setStreamDraft('');
    setChatError(null);
    await persistState(xray, []);
  };

  if (protectedReason) {
    return (
      <div className="p-4">
        <div className="sr-card p-4 text-center space-y-2">
          <AlertTriangle className="mx-auto" size={20} style={{ color: 'var(--warn-ink)' }} aria-hidden="true" />
          <div className="font-semibold">Страница защищена браузером</div>
          <p className="text-[12px]" style={{ color: 'var(--muted)' }}>
            {protectedReason}. Откройте обычный сайт (http/https), чтобы запустить рентген и контекстный чат.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {/* 30-second X-Ray section */}
        <section className="sr-card p-3 space-y-3" aria-label="Рентген страницы">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[13px] font-semibold m-0">Выжимка за 30 секунд</h2>
              <p className="text-[11.5px] m-0" style={{ color: 'var(--muted)' }}>
                Суть, 5 фактов и риски текущей страницы
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleRunXRay()}
              disabled={xrayLoading}
              className="sr-btn-primary shrink-0"
            >
              {xrayLoading ? (
                <Loader2 size={13} className="animate-spin" aria-hidden="true" />
              ) : (
                <FileSearch size={13} aria-hidden="true" />
              )}
              {xray ? 'Обновить' : 'Рентген'}
            </button>
          </div>

          {xrayError && (
            <div
              className="p-2.5 rounded-lg text-[12px]"
              style={{ background: 'var(--bad-bg)', color: 'var(--bad-ink)' }}
            >
              {xrayError}
            </div>
          )}

          {!xray && !xrayLoading && !xrayError && (
            <p className="text-[12px] m-0 py-1" style={{ color: 'var(--muted)' }}>
              Нажмите «Рентген», чтобы извлечь очищенный контент и найти скрытые условия, цены и факты.
            </p>
          )}

          {xray && (
            <div className="space-y-3 pt-1 border-t" style={{ borderColor: 'var(--border)' }}>
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wide mb-1" style={{ color: 'var(--muted)' }}>
                  Главная суть
                </div>
                <p className="text-[12.5px] m-0 leading-relaxed">{xray.summary}</p>
              </div>

              {xray.keyFacts.length > 0 && (
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide mb-1.5" style={{ color: 'var(--muted)' }}>
                    Ключевые факты ({xray.keyFacts.length})
                  </div>
                  <ul className="space-y-1.5 m-0 p-0 list-none">
                    {xray.keyFacts.map((fact, idx) => (
                      <li
                        key={idx}
                        className="p-2 rounded-lg text-[12px] border"
                        style={{ background: 'var(--surface-alt)', borderColor: 'var(--border)' }}
                      >
                        <div className="flex items-start gap-2">
                          <span
                            className="shrink-0 w-4 h-4 rounded-full text-[10px] font-bold inline-flex items-center justify-center mt-0.5"
                            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
                          >
                            {idx + 1}
                          </span>
                          <div className="space-y-1 flex-1 min-w-0">
                            <div>{fact.text}</div>
                            {fact.quote && (
                              <button
                                type="button"
                                onClick={() => void handleHighlight(fact.quote!)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded border text-left"
                                style={{
                                  background: 'var(--surface)',
                                  borderColor: 'var(--border)',
                                  color: 'var(--accent)',
                                }}
                              >
                                <Highlighter size={10} aria-hidden="true" />
                                <span className="truncate max-w-[240px]">«{fact.quote}»</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {xray.risks.length > 0 && (
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wide mb-1.5" style={{ color: 'var(--muted)' }}>
                    На что обратить внимание / риски
                  </div>
                  <div className="space-y-1.5">
                    {xray.risks.map((risk, idx) => {
                      const sev = SEVERITY_STYLES[risk.severity] ?? SEVERITY_STYLES.medium;
                      return (
                        <div
                          key={idx}
                          className="p-2.5 rounded-lg border space-y-1"
                          style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-semibold text-[12px]">{risk.title}</span>
                            <span
                              className="text-[10.5px] font-semibold px-1.5 py-0.5 rounded"
                              style={{ background: sev.bg, color: sev.ink }}
                            >
                              {sev.label}
                            </span>
                          </div>
                          <p className="text-[12px] m-0" style={{ color: 'var(--muted)' }}>
                            {risk.description}
                          </p>
                          {risk.quote && (
                            <button
                              type="button"
                              onClick={() => void handleHighlight(risk.quote!)}
                              className="inline-flex items-center gap-1 text-[11px] font-medium px-1.5 py-0.5 rounded border text-left"
                              style={{
                                background: 'var(--surface-alt)',
                                borderColor: 'var(--border)',
                                color: 'var(--accent)',
                              }}
                            >
                              <Highlighter size={10} aria-hidden="true" />
                              <span className="truncate max-w-[240px]">«{risk.quote}»</span>
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="text-[10.5px]" style={{ color: 'var(--muted)' }}>
                Провайдер: {formatProviderName(xray.provider)}
                {xray.fallbackFrom ? ` (авто-переключение с ${formatProviderName(xray.fallbackFrom)})` : ''}
              </div>
            </div>
          )}
        </section>

        {/* Contextual Chat section */}
        <section className="sr-card p-3 space-y-2.5" aria-label="Чат по странице">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[13px] font-semibold m-0">Чат по открытой странице</h2>
              <p className="text-[11.5px] m-0" style={{ color: 'var(--muted)' }}>
                Ответы строго по тексту с кликабельными цитатами
              </p>
            </div>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => void handleClearChat()}
                className="sr-btn-secondary !p-1.5"
                title="Очистить историю для этого URL"
                aria-label="Очистить историю чата"
              >
                <Trash2 size={13} aria-hidden="true" />
              </button>
            )}
          </div>

          {highlightNote && (
            <div
              className="px-2.5 py-1.5 rounded-md text-[11.5px]"
              style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
            >
              {highlightNote}
            </div>
          )}

          <div className="space-y-2">
            {messages.length === 0 && !streaming && (
              <p className="text-[12px] m-0 py-1" style={{ color: 'var(--muted)' }}>
                Задайте вопрос о тарифах, условиях договора или характеристиках на этой странице. История сохраняется для каждого URL.
              </p>
            )}

            {messages.map((msg) => (
              <div
                key={msg.id}
                className={`p-2.5 rounded-lg text-[12.5px] leading-relaxed ${
                  msg.role === 'user' ? 'ml-5' : 'mr-2'
                }`}
                style={
                  msg.role === 'user'
                    ? { background: 'var(--accent)', color: '#ffffff' }
                    : { background: 'var(--surface-alt)', color: 'var(--ink)', border: '1px solid var(--border)' }
                }
              >
                <div className="whitespace-pre-wrap break-word">{msg.content}</div>
                {msg.role === 'assistant' && msg.citations && msg.citations.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2 pt-2 border-t" style={{ borderColor: 'var(--border)' }}>
                    {msg.citations.map((quote, idx) => (
                      <button
                        key={idx}
                        type="button"
                        data-testid="citation-chip"
                        onClick={() => void handleHighlight(quote)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded border text-left"
                        style={{
                          background: 'var(--surface)',
                          borderColor: 'var(--border-strong)',
                          color: 'var(--accent)',
                        }}
                      >
                        <Highlighter size={11} aria-hidden="true" />
                        <span className="truncate max-w-[230px]">«{quote}»</span>
                      </button>
                    ))}
                  </div>
                )}
                {msg.role === 'assistant' && msg.provider && (
                  <div className="text-[10px] mt-1.5" style={{ color: 'var(--muted)' }}>
                    {formatProviderName(msg.provider)}
                    {msg.fallbackFrom ? ` (fallback с ${formatProviderName(msg.fallbackFrom)})` : ''}
                  </div>
                )}
              </div>
            ))}

            {streaming && (
              <div
                className="p-2.5 rounded-lg text-[12.5px] mr-2 border"
                style={{ background: 'var(--surface-alt)', borderColor: 'var(--border)' }}
              >
                <div className="whitespace-pre-wrap break-word">
                  {streamDraft || 'Формирую ответ...'}
                </div>
              </div>
            )}

            {chatError && (
              <div
                className="p-2.5 rounded-lg text-[12px]"
                style={{ background: 'var(--bad-bg)', color: 'var(--bad-ink)' }}
              >
                {chatError}
              </div>
            )}
            <div ref={chatEndRef} />
          </div>
        </section>
      </div>

      {/* Chat Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSendChat();
        }}
        className="p-3 border-t shrink-0"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
      >
        <div className="flex items-end gap-2">
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void handleSendChat();
              }
            }}
            rows={2}
            placeholder="Спросите о текущей странице..."
            aria-label="Вопрос по открытой странице"
            className="sr-input resize-none flex-1"
            disabled={streaming}
          />
          {streaming ? (
            <button
              type="button"
              onClick={handleStopStream}
              className="sr-btn-secondary shrink-0 h-[50px] px-3"
              aria-label="Остановить генерацию"
              title="Остановить генерацию"
            >
              <Square size={14} aria-hidden="true" />
              Стоп
            </button>
          ) : (
            <button
              type="submit"
              disabled={!input.trim()}
              className="sr-btn-primary shrink-0 h-[50px] px-3"
              aria-label="Отправить вопрос"
            >
              <Send size={14} aria-hidden="true" />
            </button>
          )}
        </div>
      </form>
    </div>
  );
}
