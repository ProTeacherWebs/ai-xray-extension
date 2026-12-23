import { useState } from 'react';
import { CheckCircle2, Eye, EyeOff, Loader2, Trash2, XCircle } from 'lucide-react';
import type {
  ExtensionSettings,
  GeminiModel,
  LLMProvider,
  OpenAIModel,
  ProviderTestResult,
  TranslateLang,
} from '../../shared/types';
import { getHostname } from '../../shared/url';

interface SettingsTabProps {
  settings: ExtensionSettings;
  activeTabUrl?: string;
  onUpdateSettings: (patch: Partial<ExtensionSettings>) => Promise<void>;
}

export function SettingsTab({ settings, activeTabUrl, onUpdateSettings }: SettingsTabProps) {
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showOpenAIKey, setShowOpenAIKey] = useState(false);
  const [showGroqKey, setShowGroqKey] = useState(false);
  const [showCmsToken, setShowCmsToken] = useState(false);

  const [testingProvider, setTestingProvider] = useState<LLMProvider | null>(null);
  const [testResults, setTestResults] = useState<Partial<Record<LLMProvider, ProviderTestResult>>>({});

  const currentDomain = getHostname(activeTabUrl);
  const domainDisabled = currentDomain
    ? settings.disabledDomains.some((d) => d.toLowerCase() === currentDomain.toLowerCase())
    : false;

  const handleToggleCurrentDomain = () => {
    if (!currentDomain) return;
    const next = domainDisabled
      ? settings.disabledDomains.filter((d) => d.toLowerCase() !== currentDomain.toLowerCase())
      : [...settings.disabledDomains, currentDomain];
    void onUpdateSettings({ disabledDomains: next });
  };

  const handleRemoveDomain = (domain: string) => {
    void onUpdateSettings({
      disabledDomains: settings.disabledDomains.filter((d) => d !== domain),
    });
  };

  const handleTestKey = async (provider: LLMProvider) => {
    setTestingProvider(provider);
    try {
      const apiKey =
        provider === 'gemini'
          ? settings.geminiApiKey
          : provider === 'openai'
            ? settings.openaiApiKey
            : settings.groqApiKey;
      const model =
        provider === 'gemini'
          ? settings.geminiModel
          : provider === 'openai'
            ? settings.openaiModel
            : settings.groqModel;
      const res = (await chrome.runtime.sendMessage({
        type: 'TEST_PROVIDER_KEY',
        provider,
        apiKey,
        model,
      })) as ProviderTestResult;
      setTestResults((prev) => ({ ...prev, [provider]: res }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [provider]: {
          ok: false,
          latencyMs: 0,
          model: '',
          error: err instanceof Error ? err.message : String(err),
        },
      }));
    } finally {
      setTestingProvider(null);
    }
  };

  return (
    <div className="p-3 space-y-3 overflow-y-auto h-full">
      {/* Provider Switch */}
      <section className="sr-card p-3 space-y-2.5">
        <h2 className="text-[13px] font-semibold m-0">LLM-провайдер</h2>
        <div className="grid grid-cols-3 gap-1.5">
          {(
            [
              { id: 'gemini', label: 'Gemini', hint: 'Vision + Text' },
              { id: 'openai', label: 'OpenAI GPT', hint: 'Vision + Text' },
              { id: 'groq', label: 'Groq', hint: 'Text' },
            ] as const
          ).map((prov) => (
            <button
              key={prov.id}
              type="button"
              onClick={() => void onUpdateSettings({ provider: prov.id })}
              className="p-2 rounded-lg border text-center"
              style={
                settings.provider === prov.id
                  ? {
                      borderColor: 'var(--accent)',
                      background: 'var(--accent-soft)',
                      color: 'var(--accent)',
                    }
                  : {
                      borderColor: 'var(--border)',
                      background: 'var(--surface)',
                      color: 'var(--muted)',
                    }
              }
            >
              <div className="text-[12px] font-semibold leading-tight">{prov.label}</div>
              <div className="text-[9.5px] opacity-80 mt-0.5">{prov.hint}</div>
            </button>
          ))}
        </div>

        <label className="flex items-start gap-2 text-[12px]">
          <input
            type="checkbox"
            checked={settings.autoFallback}
            onChange={(e) => void onUpdateSettings({ autoFallback: e.target.checked })}
            className="mt-0.5"
          />
          <span>
            Авто-переключение (fallback): если выбранный провайдер не отвечает или ключ не задан, автоматически подгружается следующий рабочий (текст: Gemini, OpenAI GPT, Groq; захват блоков Vision: Gemini и OpenAI GPT).
          </span>
        </label>
      </section>

      {/* Gemini Settings */}
      <section className="sr-card p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[12.5px] font-semibold m-0">Google Gemini</h3>
          <span className="text-[10.5px]" style={{ color: 'var(--muted)' }}>
            Текст + Vision
          </span>
        </div>

        <div className="space-y-1">
          <label htmlFor="gemini-key" className="block text-[11.5px] font-medium">
            API-ключ Gemini
          </label>
          <div className="flex gap-1.5">
            <input
              id="gemini-key"
              type={showGeminiKey ? 'text' : 'password'}
              value={settings.geminiApiKey}
              onChange={(e) => void onUpdateSettings({ geminiApiKey: e.target.value })}
              placeholder="AIza..."
              className="sr-input flex-1"
            />
            <button
              type="button"
              onClick={() => setShowGeminiKey((v) => !v)}
              className="sr-btn-secondary !px-2.5"
              aria-label={showGeminiKey ? 'Скрыть ключ Gemini' : 'Показать ключ Gemini'}
            >
              {showGeminiKey ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
            </button>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="gemini-model" className="block text-[11.5px] font-medium">
            Модель Gemini
          </label>
          <select
            id="gemini-model"
            value={settings.geminiModel}
            onChange={(e) => void onUpdateSettings({ geminiModel: e.target.value as GeminiModel })}
            className="sr-input"
          >
            <option value="gemini-2.5-flash">gemini-2.5-flash</option>
            <option value="gemini-3.1-flash-lite">gemini-3.1-flash-lite</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => void handleTestKey('gemini')}
          disabled={testingProvider === 'gemini' || !settings.geminiApiKey.trim()}
          className="sr-btn-secondary w-full"
        >
          {testingProvider === 'gemini' && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
          Проверить ключ Gemini
        </button>

        {testResults.gemini && (
          <div
            className="flex items-start gap-1.5 p-2 rounded-lg text-[11.5px]"
            style={{
              background: testResults.gemini.ok ? 'var(--good-bg)' : 'var(--bad-bg)',
              color: testResults.gemini.ok ? 'var(--good-ink)' : 'var(--bad-ink)',
            }}
          >
            {testResults.gemini.ok ? (
              <CheckCircle2 size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <XCircle size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span>
              {testResults.gemini.ok
                ? `Ключ работает (${testResults.gemini.latencyMs} мс)`
                : testResults.gemini.error}
            </span>
          </div>
        )}
      </section>

      {/* OpenAI (GPT) Settings */}
      <section className="sr-card p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[12.5px] font-semibold m-0">OpenAI (GPT)</h3>
          <span className="text-[10.5px]" style={{ color: 'var(--muted)' }}>
            Текст + Vision
          </span>
        </div>

        <div className="space-y-1">
          <label htmlFor="openai-key" className="block text-[11.5px] font-medium">
            API-ключ OpenAI
          </label>
          <div className="flex gap-1.5">
            <input
              id="openai-key"
              type={showOpenAIKey ? 'text' : 'password'}
              value={settings.openaiApiKey}
              onChange={(e) => void onUpdateSettings({ openaiApiKey: e.target.value })}
              placeholder="sk-..."
              className="sr-input flex-1"
            />
            <button
              type="button"
              onClick={() => setShowOpenAIKey((v) => !v)}
              className="sr-btn-secondary !px-2.5"
              aria-label={showOpenAIKey ? 'Скрыть ключ OpenAI' : 'Показать ключ OpenAI'}
            >
              {showOpenAIKey ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
            </button>
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="openai-model" className="block text-[11.5px] font-medium">
            Модель GPT
          </label>
          <select
            id="openai-model"
            value={settings.openaiModel}
            onChange={(e) => void onUpdateSettings({ openaiModel: e.target.value as OpenAIModel })}
            className="sr-input"
          >
            <option value="gpt-4o-mini">gpt-4o-mini</option>
            <option value="gpt-4.1-mini">gpt-4.1-mini</option>
            <option value="gpt-4o">gpt-4o</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => void handleTestKey('openai')}
          disabled={testingProvider === 'openai' || !settings.openaiApiKey.trim()}
          className="sr-btn-secondary w-full"
        >
          {testingProvider === 'openai' && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
          Проверить ключ OpenAI
        </button>

        {testResults.openai && (
          <div
            className="flex items-start gap-1.5 p-2 rounded-lg text-[11.5px]"
            style={{
              background: testResults.openai.ok ? 'var(--good-bg)' : 'var(--bad-bg)',
              color: testResults.openai.ok ? 'var(--good-ink)' : 'var(--bad-ink)',
            }}
          >
            {testResults.openai.ok ? (
              <CheckCircle2 size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <XCircle size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span>
              {testResults.openai.ok
                ? `Ключ работает (${testResults.openai.latencyMs} мс)`
                : testResults.openai.error}
            </span>
          </div>
        )}
      </section>

      {/* Groq Settings */}
      <section className="sr-card p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[12.5px] font-semibold m-0">Groq</h3>
          <span className="text-[10.5px]" style={{ color: 'var(--muted)' }}>
            openai/gpt-oss-120b
          </span>
        </div>

        <div className="space-y-1">
          <label htmlFor="groq-key" className="block text-[11.5px] font-medium">
            API-ключ Groq
          </label>
          <div className="flex gap-1.5">
            <input
              id="groq-key"
              type={showGroqKey ? 'text' : 'password'}
              value={settings.groqApiKey}
              onChange={(e) => void onUpdateSettings({ groqApiKey: e.target.value })}
              placeholder="gsk_..."
              className="sr-input flex-1"
            />
            <button
              type="button"
              onClick={() => setShowGroqKey((v) => !v)}
              className="sr-btn-secondary !px-2.5"
              aria-label={showGroqKey ? 'Скрыть ключ Groq' : 'Показать ключ Groq'}
            >
              {showGroqKey ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleTestKey('groq')}
          disabled={testingProvider === 'groq' || !settings.groqApiKey.trim()}
          className="sr-btn-secondary w-full"
        >
          {testingProvider === 'groq' && <Loader2 size={13} className="animate-spin" aria-hidden="true" />}
          Проверить ключ Groq
        </button>

        {testResults.groq && (
          <div
            className="flex items-start gap-1.5 p-2 rounded-lg text-[11.5px]"
            style={{
              background: testResults.groq.ok ? 'var(--good-bg)' : 'var(--bad-bg)',
              color: testResults.groq.ok ? 'var(--good-ink)' : 'var(--bad-ink)',
            }}
          >
            {testResults.groq.ok ? (
              <CheckCircle2 size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <XCircle size={14} className="shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <span>
              {testResults.groq.ok
                ? `Ключ работает (${testResults.groq.latencyMs} мс)`
                : testResults.groq.error}
            </span>
          </div>
        )}
      </section>

      {/* Selection Mini-Menu Controls */}
      <section className="sr-card p-3 space-y-2.5">
        <h3 className="text-[12.5px] font-semibold m-0">Мини-меню выделения текста</h3>

        <label className="flex items-center gap-2 text-[12px]">
          <input
            type="checkbox"
            checked={settings.selectionMenuEnabled}
            onChange={(e) => void onUpdateSettings({ selectionMenuEnabled: e.target.checked })}
          />
          Включить всплывающее меню глобально
        </label>

        {currentDomain && (
          <label className="flex items-center gap-2 text-[12px]">
            <input
              type="checkbox"
              checked={!domainDisabled}
              onChange={handleToggleCurrentDomain}
              disabled={!settings.selectionMenuEnabled}
            />
            Показывать на {currentDomain}
          </label>
        )}

        <div className="space-y-1">
          <label htmlFor="default-lang" className="block text-[11.5px] font-medium">
            Язык перевода по умолчанию
          </label>
          <select
            id="default-lang"
            value={settings.defaultTranslateLang}
            onChange={(e) =>
              void onUpdateSettings({ defaultTranslateLang: e.target.value as TranslateLang })
            }
            className="sr-input"
          >
            <option value="RU">RU (Русский)</option>
            <option value="UZ">UZ (O&apos;zbekcha)</option>
            <option value="EN">EN (English)</option>
          </select>
        </div>

        {settings.disabledDomains.length > 0 && (
          <div className="space-y-1 pt-1">
            <div className="text-[11px]" style={{ color: 'var(--muted)' }}>
              Отключено на доменах:
            </div>
            <div className="flex flex-wrap gap-1.5">
              {settings.disabledDomains.map((dom) => (
                <span
                  key={dom}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px]"
                  style={{ borderColor: 'var(--border)', background: 'var(--surface-alt)' }}
                >
                  {dom}
                  <button
                    type="button"
                    onClick={() => handleRemoveDomain(dom)}
                    aria-label={`Удалить ${dom} из исключений`}
                    className="opacity-70 hover:opacity-100"
                  >
                    <Trash2 size={10} aria-hidden="true" />
                  </button>
                </span>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* CMS Integration */}
      <section className="sr-card p-3 space-y-2">
        <h3 className="text-[12.5px] font-semibold m-0">Интеграция с CMS</h3>

        <div className="space-y-1">
          <label htmlFor="cms-url" className="block text-[11.5px] font-medium">
            URL моей CMS
          </label>
          <input
            id="cms-url"
            type="url"
            value={settings.cmsUrl}
            onChange={(e) => void onUpdateSettings({ cmsUrl: e.target.value })}
            placeholder="http://localhost:3000"
            className="sr-input"
          />
          <div className="text-[10.5px]" style={{ color: 'var(--muted)' }}>
            Поддерживаются локальный адрес и Vercel URL
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="cms-token" className="block text-[11.5px] font-medium">
            Bearer-токен (необязательно)
          </label>
          <div className="flex gap-1.5">
            <input
              id="cms-token"
              type={showCmsToken ? 'text' : 'password'}
              value={settings.cmsToken}
              onChange={(e) => void onUpdateSettings({ cmsToken: e.target.value })}
              placeholder="Токен авторизации для /api/blocks/import"
              className="sr-input flex-1"
            />
            <button
              type="button"
              onClick={() => setShowCmsToken((v) => !v)}
              className="sr-btn-secondary !px-2.5"
              aria-label={showCmsToken ? 'Скрыть токен CMS' : 'Показать токен CMS'}
            >
              {showCmsToken ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </section>

      {/* Theme */}
      <section className="sr-card p-3 space-y-2">
        <h3 className="text-[12.5px] font-semibold m-0">Тема оформления</h3>
        <div className="grid grid-cols-2 gap-2">
          {(['light', 'dark'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => void onUpdateSettings({ theme: t })}
              className="p-2 rounded-lg border text-[12px] font-medium"
              style={
                settings.theme === t
                  ? {
                      borderColor: 'var(--accent)',
                      background: 'var(--accent-soft)',
                      color: 'var(--accent)',
                    }
                  : { borderColor: 'var(--border)', background: 'var(--surface)' }
              }
            >
              {t === 'light' ? 'Светлая' : 'Тёмная'}
            </button>
          ))}
        </div>
      </section>

      <p className="text-[11px] text-center m-0 pb-2" style={{ color: 'var(--muted)' }}>
        Все ключи и настройки хранятся исключительно в chrome.storage.local.
      </p>
    </div>
  );
}
