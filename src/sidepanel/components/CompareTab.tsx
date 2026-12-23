import { useEffect, useState } from 'react';
import { Columns2, Download, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { comparisonToCsv, comparisonToMarkdown } from '../../shared/exportUtils';
import type { ComparisonResult, OpenTabInfo } from '../../shared/types';
import { triggerFileDownload } from '../helpers';

const CATEGORY_LABELS: Record<string, string> = {
  price: 'Цена',
  specs: 'Параметры',
  pros: 'Плюсы',
  cons: 'Минусы',
  nuances: 'Скрытые нюансы',
};

export function CompareTab() {
  const [tabs, setTabs] = useState<OpenTabInfo[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [goal, setGoal] = useState('');
  const [loading, setLoading] = useState(false);
  const [loadingTabs, setLoadingTabs] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ComparisonResult | null>(null);

  const loadTabs = async () => {
    setLoadingTabs(true);
    try {
      const res = (await chrome.runtime.sendMessage({ type: 'GET_OPEN_TABS' })) as {
        ok?: boolean;
        tabs?: OpenTabInfo[];
      };
      if (res?.ok && Array.isArray(res.tabs)) {
        setTabs(res.tabs);
        setSelectedIds((prev) => prev.filter((id) => res.tabs!.some((t) => t.id === id && !t.isProtected)));
      }
    } catch {
      setError('Не удалось получить список открытых вкладок.');
    } finally {
      setLoadingTabs(false);
    }
  };

  useEffect(() => {
    void loadTabs();
  }, []);

  const toggleTab = (id: number) => {
    setSelectedIds((prev) => {
      if (prev.includes(id)) {
        return prev.filter((x) => x !== id);
      }
      if (prev.length >= 5) return prev;
      return [...prev, id];
    });
  };

  const handleCompare = async () => {
    if (selectedIds.length < 2) {
      setError('Выберите от 2 до 5 открытых вкладок.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'COMPARE_TABS',
        tabIds: selectedIds,
        goal: goal.trim(),
      })) as { ok?: boolean; comparison?: ComparisonResult; error?: string };

      if (!res?.ok || !res.comparison) {
        throw new Error(res?.error || 'Не удалось сравнить выбранные вкладки.');
      }
      setResult(res.comparison);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleActivateTab = async (tabId: number) => {
    await chrome.runtime.sendMessage({ type: 'ACTIVATE_TAB', tabId }).catch(() => {});
  };

  const handleExportMarkdown = () => {
    if (!result) return;
    triggerFileDownload('siteray-comparison.md', comparisonToMarkdown(result), 'text/markdown;charset=utf-8');
  };

  const handleExportCsv = () => {
    if (!result) return;
    triggerFileDownload('siteray-comparison.csv', comparisonToCsv(result), 'text/csv;charset=utf-8');
  };

  return (
    <div className="p-3 space-y-3 overflow-y-auto h-full">
      <section className="sr-card p-3 space-y-2.5" aria-label="Выбор вкладок для сравнения">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[13px] font-semibold m-0">Вкладки текущего окна</h2>
            <p className="text-[11.5px] m-0" style={{ color: 'var(--muted)' }}>
              Выберите от 2 до 5 страниц (выбрано: {selectedIds.length}/5)
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadTabs()}
            disabled={loadingTabs}
            className="sr-btn-secondary !p-1.5"
            aria-label="Обновить список вкладок"
            title="Обновить список вкладок"
          >
            <RefreshCw size={13} className={loadingTabs ? 'animate-spin' : ''} aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
          {tabs.length === 0 && (
            <p className="text-[12px] m-0 py-2" style={{ color: 'var(--muted)' }}>
              Открытые вкладки не найдены.
            </p>
          )}

          {tabs.map((tab) => {
            const checked = selectedIds.includes(tab.id);
            const disabled = tab.isProtected || (!checked && selectedIds.length >= 5);
            return (
              <label
                key={tab.id}
                className="flex items-start gap-2.5 p-2 rounded-lg border transition-colors"
                style={{
                  borderColor: checked ? 'var(--accent)' : 'var(--border)',
                  background: checked ? 'var(--accent-soft)' : 'var(--surface)',
                  opacity: tab.isProtected ? 0.6 : 1,
                }}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => toggleTab(tab.id)}
                  className="mt-1 shrink-0"
                />
                {tab.favIconUrl ? (
                  <img
                    src={tab.favIconUrl}
                    alt=""
                    width={16}
                    height={16}
                    className="w-4 h-4 rounded-sm mt-0.5 shrink-0"
                  />
                ) : (
                  <div
                    className="w-4 h-4 rounded-sm mt-0.5 shrink-0 text-[9px] font-bold flex items-center justify-center"
                    style={{ background: 'var(--surface-alt)', color: 'var(--muted)' }}
                  >
                    {(tab.domain || '?').slice(0, 1).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-[12px] font-medium truncate">{tab.title}</div>
                  <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>
                    {tab.isProtected ? `Недоступно: ${tab.protectedReason}` : tab.domain}
                  </div>
                </div>
              </label>
            );
          })}
        </div>

        <div className="space-y-1.5 pt-1">
          <label htmlFor="compare-goal" className="block text-[11.5px] font-medium">
            Критерий / цель выбора (необязательно)
          </label>
          <input
            id="compare-goal"
            type="text"
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Например: максимум выгоды до 5 млн сум или для учёбы"
            className="sr-input"
          />
        </div>

        {error && (
          <div className="p-2.5 rounded-lg text-[12px]" style={{ background: 'var(--bad-bg)', color: 'var(--bad-ink)' }}>
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleCompare()}
          disabled={loading || selectedIds.length < 2}
          className="sr-btn-primary w-full"
        >
          {loading ? (
            <Loader2 size={14} className="animate-spin" aria-hidden="true" />
          ) : (
            <Columns2 size={14} aria-hidden="true" />
          )}
          {loading ? 'Сравниваю вкладки...' : `Сравнить выбранные (${selectedIds.length})`}
        </button>
      </section>

      {result && (
        <section className="sr-card p-3 space-y-3" aria-label="Результат сравнения">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-[13.5px] font-semibold m-0">{result.title}</h2>
              {result.goal && (
                <p className="text-[11.5px] m-0" style={{ color: 'var(--muted)' }}>
                  Цель: {result.goal}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleExportMarkdown}
                className="sr-btn-secondary !py-1 !px-2 !text-[11px]"
              >
                <Download size={12} aria-hidden="true" />
                MD
              </button>
              <button
                type="button"
                onClick={handleExportCsv}
                className="sr-btn-secondary !py-1 !px-2 !text-[11px]"
              >
                <Download size={12} aria-hidden="true" />
                CSV
              </button>
            </div>
          </div>

          <div className="overflow-x-auto border rounded-lg" style={{ borderColor: 'var(--border)' }}>
            <table className="w-full border-collapse text-[11.5px]">
              <thead>
                <tr style={{ background: 'var(--surface-alt)' }}>
                  <th
                    className="text-left p-2 font-semibold border-b border-r sticky left-0 z-10 min-w-[110px]"
                    style={{ borderColor: 'var(--border)', background: 'var(--surface-alt)' }}
                  >
                    Критерий
                  </th>
                  {result.tabs.map((tab) => (
                    <th
                      key={tab.tabId}
                      className="text-left p-2 font-semibold border-b min-w-[130px]"
                      style={{ borderColor: 'var(--border)' }}
                    >
                      <button
                        type="button"
                        onClick={() => void handleActivateTab(tab.tabId)}
                        className="inline-flex items-start gap-1 text-left font-semibold hover:underline"
                        style={{ color: 'var(--accent)' }}
                        title={`Перейти к вкладке: ${tab.title}`}
                      >
                        <span className="line-clamp-2">{tab.title}</span>
                        <ExternalLink size={11} className="shrink-0 mt-0.5" aria-hidden="true" />
                      </button>
                      <div className="text-[10px] font-normal mt-0.5" style={{ color: 'var(--muted)' }}>
                        {tab.domain}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row, rowIdx) => (
                  <tr key={rowIdx} className="border-b last:border-b-0" style={{ borderColor: 'var(--border)' }}>
                    <td
                      className="p-2 font-medium border-r sticky left-0 align-top"
                      style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}
                    >
                      <div>{row.criterion}</div>
                      <div className="text-[10px]" style={{ color: 'var(--muted)' }}>
                        {CATEGORY_LABELS[row.category] ?? row.category}
                      </div>
                    </td>
                    {result.tabs.map((tab, colIdx) => {
                      const isBest = row.bestTabIndex === colIdx;
                      return (
                        <td
                          key={tab.tabId}
                          className="p-2 align-top"
                          style={isBest ? { background: 'var(--good-bg)', color: 'var(--good-ink)' } : undefined}
                        >
                          <div>{row.values[colIdx] ?? 'Нет данных'}</div>
                          {isBest && (
                            <span className="inline-block mt-1 text-[10px] font-semibold">
                              Лучшее
                            </span>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div
            className="p-3 rounded-lg border space-y-1.5"
            style={{ background: 'var(--accent-soft)', borderColor: 'var(--border)' }}
          >
            <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--accent)' }}>
              Итоговый вердикт
            </div>
            {result.verdict.winnerLabel && (
              <div className="text-[13px] font-semibold">Лидер: {result.verdict.winnerLabel}</div>
            )}
            <p className="text-[12px] m-0">{result.verdict.summary}</p>
            {result.verdict.reasoning.length > 0 && (
              <ul className="m-0 pl-4 space-y-0.5 text-[11.5px]">
                {result.verdict.reasoning.map((item, idx) => (
                  <li key={idx}>{item}</li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
