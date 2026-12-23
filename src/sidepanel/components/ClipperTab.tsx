import { useEffect, useState } from 'react';
import {
  Check,
  Code,
  Copy,
  Crosshair,
  FileText,
  Loader2,
  RotateCcw,
  Send,
  X,
} from 'lucide-react';
import { getLastCapturedBlock } from '../../shared/storage';
import type {
  BlockCategory,
  CapturedBlockData,
  CmsImportResponse,
  ExtensionSettings,
  GeneratedBlockResult,
} from '../../shared/types';
import { getProtectedReason } from '../../shared/url';
import { ensureContentScript } from '../helpers';
import { BlockPreview } from './BlockPreview';

interface ClipperTabProps {
  activeTab: chrome.tabs.Tab | null;
  settings: ExtensionSettings;
  capturedBlock: CapturedBlockData | null;
  onBlockChange: (block: CapturedBlockData | null) => void;
}

const CATEGORIES: Array<{ value: BlockCategory; label: string }> = [
  { value: 'hero', label: 'Hero' },
  { value: 'features', label: 'Преимущества (features)' },
  { value: 'pricing', label: 'Тарифы (pricing)' },
  { value: 'testimonials', label: 'Отзывы (testimonials)' },
  { value: 'cta', label: 'Призыв (cta)' },
  { value: 'footer', label: 'Футер (footer)' },
  { value: 'custom', label: 'Другое (custom)' },
];

export function ClipperTab({ activeTab, settings, capturedBlock, onBlockChange }: ClipperTabProps) {
  const [inspecting, setInspecting] = useState(false);
  const [captureMotion, setCaptureMotion] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [generatingBlock, setGeneratingBlock] = useState(false);
  const [blockError, setBlockError] = useState<string | null>(null);
  const [generatedBlock, setGeneratedBlock] = useState<GeneratedBlockResult | null>(null);

  const [generatingPrompt, setGeneratingPrompt] = useState(false);
  const [promptError, setPromptError] = useState<string | null>(null);
  const [designPrompt, setDesignPrompt] = useState('');
  const [promptCopied, setPromptCopied] = useState(false);

  const [cmsName, setCmsName] = useState('');
  const [cmsCategory, setCmsCategory] = useState<BlockCategory>('custom');
  const [sendingCms, setSendingCms] = useState(false);
  const [cmsStatus, setCmsStatus] = useState<{ ok: boolean; text: string } | null>(null);

  const protectedReason = getProtectedReason(activeTab?.url);

  // Restore last captured block on mount if none in state
  useEffect(() => {
    if (capturedBlock) return;
    void getLastCapturedBlock().then((saved) => {
      if (saved) onBlockChange(saved);
    });
  }, [capturedBlock, onBlockChange]);

  // Listen to inspector cancellation from Content Script
  useEffect(() => {
    const onMsg = (msg: { type?: string }) => {
      if (msg?.type === 'INSPECTOR_STOPPED') {
        setInspecting(false);
      } else if (msg?.type === 'BLOCK_CAPTURED') {
        setInspecting(false);
      }
    };
    chrome.runtime.onMessage.addListener(onMsg);
    return () => chrome.runtime.onMessage.removeListener(onMsg);
  }, []);

  // Pre-fill CMS form when generated block arrives
  useEffect(() => {
    if (!generatedBlock) return;
    setCmsName(generatedBlock.name);
    setCmsCategory(generatedBlock.category);
  }, [generatedBlock]);

  const handleToggleInspector = async () => {
    if (!activeTab?.id) return;
    setStatusError(null);

    if (inspecting) {
      await chrome.tabs.sendMessage(activeTab.id, { type: 'STOP_INSPECTOR' }).catch(() => {});
      setInspecting(false);
      return;
    }

    if (protectedReason) {
      setStatusError(protectedReason);
      return;
    }

    const ready = await ensureContentScript(activeTab.id);
    if (!ready.ok) {
      setStatusError(ready.error || 'Не удалось запустить инспектор на странице.');
      return;
    }

    try {
      await chrome.tabs.sendMessage(activeTab.id, {
        type: 'START_INSPECTOR',
        captureMotion,
      });
      setInspecting(true);
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleGenerateBlock = async () => {
    if (!capturedBlock) return;
    setGeneratingBlock(true);
    setBlockError(null);
    setCmsStatus(null);
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'GENERATE_BLOCK_CODE',
        capture: capturedBlock,
      })) as { ok?: boolean; block?: GeneratedBlockResult; error?: string };

      if (!res?.ok || !res.block) {
        throw new Error(res?.error || 'Не удалось воссоздать блок через Gemini Vision.');
      }
      setGeneratedBlock(res.block);
    } catch (err) {
      setBlockError(err instanceof Error ? err.message : String(err));
    } finally {
      setGeneratingBlock(false);
    }
  };

  const handleGenerateDesignPrompt = async () => {
    if (!capturedBlock) return;
    setGeneratingPrompt(true);
    setPromptError(null);
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'GENERATE_DESIGN_PROMPT',
        capture: capturedBlock,
      })) as { ok?: boolean; designPrompt?: string; error?: string };

      if (!res?.ok || !res.designPrompt) {
        throw new Error(res?.error || 'Не удалось создать дизайн-промпт через Gemini Vision.');
      }
      setDesignPrompt(res.designPrompt);
    } catch (err) {
      setPromptError(err instanceof Error ? err.message : String(err));
    } finally {
      setGeneratingPrompt(false);
    }
  };

  const handleSendToCms = async () => {
    if (!capturedBlock || (!generatedBlock && !designPrompt)) return;
    setSendingCms(true);
    setCmsStatus(null);
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'SEND_BLOCK_TO_CMS',
        payload: {
          name: cmsName.trim() || generatedBlock?.name || 'Новый блок',
          category: cmsCategory,
          sourceUrl: capturedBlock.sourceUrl,
          previewImage: capturedBlock.screenshots[0] ?? '',
          html: generatedBlock?.html ?? '',
          designPrompt,
          fields: generatedBlock?.fields ?? { ru: {}, uz: {} },
        },
      })) as CmsImportResponse;

      if (!res?.ok) {
        setCmsStatus({ ok: false, text: res?.error || 'Ошибка отправки в CMS.' });
        return;
      }
      setCmsStatus({ ok: true, text: `Блок отправлен в CMS (HTTP ${res.status}).` });
    } catch (err) {
      setCmsStatus({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setSendingCms(false);
    }
  };

  const handleCopyPrompt = () => {
    navigator.clipboard?.writeText(designPrompt).catch(() => {});
    setPromptCopied(true);
    window.setTimeout(() => setPromptCopied(false), 1400);
  };

  return (
    <div className="p-3 space-y-3 overflow-y-auto h-full">
      {/* Inspector Controls */}
      <section className="sr-card p-3 space-y-2.5" aria-label="Инспектор блоков">
        <div>
          <h2 className="text-[13px] font-semibold m-0">Захват блока со страницы</h2>
          <p className="text-[11.5px] m-0" style={{ color: 'var(--muted)' }}>
            ArrowUp / ArrowDown или Alt + колесо меняют уровень элемента, Esc отменяет
          </p>
        </div>

        <label className="flex items-center gap-2 text-[12px]">
          <input
            type="checkbox"
            checked={captureMotion}
            onChange={(e) => setCaptureMotion(e.target.checked)}
            disabled={inspecting}
          />
          Захватить движение (3 кадра с паузой 350 мс)
        </label>

        {statusError && (
          <div className="p-2 rounded-lg text-[12px]" style={{ background: 'var(--bad-bg)', color: 'var(--bad-ink)' }}>
            {statusError}
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleToggleInspector()}
          disabled={Boolean(protectedReason)}
          className={inspecting ? 'sr-btn-secondary w-full' : 'sr-btn-primary w-full'}
        >
          {inspecting ? <X size={14} aria-hidden="true" /> : <Crosshair size={14} aria-hidden="true" />}
          {inspecting ? 'Отменить выбор блока' : 'Выбрать блок на странице'}
        </button>
      </section>

      {/* Captured Block Snapshot */}
      {capturedBlock && (
        <section className="sr-card p-3 space-y-3" aria-label="Данные захваченного блока">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold truncate">
                {capturedBlock.tagName} · {Math.round(capturedBlock.rect.width)}×
                {Math.round(capturedBlock.rect.height)}px
              </div>
              <div className="text-[11px] truncate" style={{ color: 'var(--muted)' }}>
                {capturedBlock.selector}
              </div>
            </div>
            <span
              className="text-[10.5px] font-semibold px-2 py-0.5 rounded border shrink-0"
              style={{ borderColor: 'var(--border)', background: 'var(--surface-alt)' }}
            >
              {capturedBlock.styles.theme === 'dark' ? 'Тёмная тема' : 'Светлая тема'}
            </span>
          </div>

          {/* Screenshot Strip (1 or 3 frames) */}
          {capturedBlock.screenshots.length > 0 && (
            <div className={`grid gap-1.5 ${capturedBlock.screenshots.length > 1 ? 'grid-cols-3' : 'grid-cols-1'}`}>
              {capturedBlock.screenshots.map((shot, idx) => (
                <div
                  key={idx}
                  className="rounded-lg overflow-hidden border relative"
                  style={{ borderColor: 'var(--border)', background: 'var(--surface-alt)' }}
                >
                  <img
                    src={shot}
                    alt={`Кадр ${idx + 1} захваченного блока`}
                    className="w-full h-24 object-cover block"
                  />
                  {capturedBlock.screenshots.length > 1 && (
                    <span
                      className="absolute bottom-1 right-1 text-[10px] font-semibold px-1.5 py-0.5 rounded"
                      style={{ background: 'rgba(17,18,22,0.8)', color: '#fff' }}
                    >
                      {idx + 1}/3
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Extracted style & animation metadata */}
          <div className="grid grid-cols-2 gap-1.5 text-[11px]">
            <div
              className="p-2 rounded-lg border flex items-center gap-2 min-w-0"
              style={{ borderColor: 'var(--border)', background: 'var(--surface-alt)' }}
            >
              <span
                className="w-4 h-4 rounded border shrink-0"
                style={{
                  background: capturedBlock.styles.effectiveBackground,
                  borderColor: 'var(--border-strong)',
                }}
              />
              <span className="truncate" title={capturedBlock.styles.effectiveBackground}>
                Фон: {capturedBlock.styles.effectiveBackgroundSource}
              </span>
            </div>
            <div
              className="p-2 rounded-lg border"
              style={{ borderColor: 'var(--border)', background: 'var(--surface-alt)' }}
            >
              Фото: {capturedBlock.images.length} шт.
            </div>
            <div
              className="p-2 rounded-lg border"
              style={{ borderColor: 'var(--border)', background: 'var(--surface-alt)' }}
            >
              Анимации: {capturedBlock.animations.webAnimations.length} · переходы: {capturedBlock.animations.transitions.length}
            </div>
            <div
              className="p-2 rounded-lg border"
              style={{ borderColor: 'var(--border)', background: 'var(--surface-alt)' }}
            >
              @keyframes: {capturedBlock.animations.keyframes.length} · :hover: {capturedBlock.animations.hoverRules.length}
            </div>
          </div>

          {/* Two Vision generation buttons */}
          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => void handleGenerateBlock()}
              disabled={generatingBlock || generatingPrompt}
              className="sr-btn-primary w-full"
            >
              {generatingBlock ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <Code size={14} aria-hidden="true" />
              )}
              {generatingBlock ? 'Воссоздаю через Gemini Vision...' : 'Воссоздать блок (HTML + CSS)'}
            </button>

            <button
              type="button"
              onClick={() => void handleGenerateDesignPrompt()}
              disabled={generatingPrompt || generatingBlock}
              className="sr-btn-secondary w-full"
            >
              {generatingPrompt ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <FileText size={14} aria-hidden="true" />
              )}
              {generatingPrompt ? 'Готовлю дизайн-промпт...' : 'Дизайн-промпт под блок'}
            </button>
          </div>

          {blockError && (
            <div
              className="p-2.5 rounded-lg space-y-2 text-[12px]"
              style={{ background: 'var(--bad-bg)', color: 'var(--bad-ink)' }}
            >
              <div>{blockError}</div>
              <button
                type="button"
                onClick={() => void handleGenerateBlock()}
                className="sr-btn-secondary !py-1 !px-2 !text-[11.5px]"
              >
                <RotateCcw size={12} aria-hidden="true" />
                Повторить
              </button>
            </div>
          )}

          {promptError && (
            <div
              className="p-2.5 rounded-lg space-y-2 text-[12px]"
              style={{ background: 'var(--bad-bg)', color: 'var(--bad-ink)' }}
            >
              <div>{promptError}</div>
              <button
                type="button"
                onClick={() => void handleGenerateDesignPrompt()}
                className="sr-btn-secondary !py-1 !px-2 !text-[11.5px]"
              >
                <RotateCcw size={12} aria-hidden="true" />
                Повторить
              </button>
            </div>
          )}
        </section>
      )}

      {/* Live Interactive Sandbox Preview */}
      {generatedBlock && (
        <section className="space-y-2" aria-label="Живое превью блока">
          <BlockPreview
            block={generatedBlock}
            designPrompt={designPrompt}
            previewImage={capturedBlock?.screenshots[0]}
          />
        </section>
      )}

      {/* Design Prompt Output */}
      {designPrompt && (
        <section className="sr-card p-3 space-y-2" aria-label="Дизайн-промпт блока">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[12.5px] font-semibold m-0">Дизайн-промпт</h3>
            <button type="button" onClick={handleCopyPrompt} className="sr-btn-secondary !py-1 !px-2 !text-[11px]">
              {promptCopied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
              {promptCopied ? 'Скопировано' : 'Копировать'}
            </button>
          </div>
          <pre
            className="text-[11.5px] whitespace-pre-wrap break-word m-0 max-h-60 overflow-y-auto p-2.5 rounded-lg border"
            style={{ background: 'var(--surface-alt)', borderColor: 'var(--border)' }}
          >
            {designPrompt}
          </pre>
        </section>
      )}

      {/* CMS Import Form */}
      {capturedBlock && (generatedBlock || designPrompt) && (
        <section className="sr-card p-3 space-y-2.5" aria-label="Отправка в CMS">
          <div>
            <h3 className="text-[13px] font-semibold m-0">Отправить в CMS</h3>
            <p className="text-[11px] m-0 truncate" style={{ color: 'var(--muted)' }}>
              POST {(settings.cmsUrl || 'http://localhost:3000').replace(/\/+$/, '')}/api/blocks/import
            </p>
          </div>

          <div className="space-y-1">
            <label htmlFor="cms-block-name" className="block text-[11.5px] font-medium">
              Название блока
            </label>
            <input
              id="cms-block-name"
              type="text"
              value={cmsName}
              onChange={(e) => setCmsName(e.target.value)}
              placeholder="Например: Главный экран с карточками"
              className="sr-input"
            />
          </div>

          <div className="space-y-1">
            <label htmlFor="cms-block-cat" className="block text-[11.5px] font-medium">
              Категория
            </label>
            <select
              id="cms-block-cat"
              value={cmsCategory}
              onChange={(e) => setCmsCategory(e.target.value as BlockCategory)}
              className="sr-input"
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          {cmsStatus && (
            <div
              className="p-2 rounded-lg text-[12px]"
              style={{
                background: cmsStatus.ok ? 'var(--good-bg)' : 'var(--bad-bg)',
                color: cmsStatus.ok ? 'var(--good-ink)' : 'var(--bad-ink)',
              }}
            >
              {cmsStatus.text}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleSendToCms()}
            disabled={sendingCms}
            className="sr-btn-primary w-full"
          >
            {sendingCms ? (
              <Loader2 size={14} className="animate-spin" aria-hidden="true" />
            ) : (
              <Send size={14} aria-hidden="true" />
            )}
            {sendingCms ? 'Отправляю в CMS...' : 'Отправить в CMS'}
          </button>
        </section>
      )}
    </div>
  );
}
