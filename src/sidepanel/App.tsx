import { useCallback, useEffect, useState } from 'react';
import { Columns2, Crosshair, FileSearch, Moon, Settings, Sun } from 'lucide-react';
import {
  consumePendingChatSelection,
  DEFAULT_SETTINGS,
  getSettings,
  saveSettings,
  SETTINGS_KEY,
} from '../shared/storage';
import {
  formatProviderName,
  type CapturedBlockData,
  type ExtensionSettings,
  type PendingChatSelection,
} from '../shared/types';
import { getHostname, isProtectedUrl } from '../shared/url';
import { ClipperTab } from './components/ClipperTab';
import { CompareTab } from './components/CompareTab';
import { SettingsTab } from './components/SettingsTab';
import { XRayChatTab } from './components/XRayChatTab';
import { resolveActiveWebTab } from './helpers';

type ActivePanelTab = 'xray' | 'compare' | 'clipper' | 'settings';

const NAV_ITEMS: Array<{ id: ActivePanelTab; label: string; icon: typeof FileSearch }> = [
  { id: 'xray', label: 'Рентген', icon: FileSearch },
  { id: 'compare', label: 'Сравнение', icon: Columns2 },
  { id: 'clipper', label: 'Захват', icon: Crosshair },
  { id: 'settings', label: 'Настройки', icon: Settings },
];

export function App() {
  const [panelTab, setPanelTab] = useState<ActivePanelTab>('xray');
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [activeTab, setActiveTab] = useState<chrome.tabs.Tab | null>(null);
  const [pendingSelection, setPendingSelection] = useState<PendingChatSelection | null>(null);
  const [capturedBlock, setCapturedBlock] = useState<CapturedBlockData | null>(null);

  const refreshActiveTab = useCallback(async () => {
    const tab = await resolveActiveWebTab();
    setActiveTab(tab);
  }, []);

  useEffect(() => {
    void getSettings().then(setSettings);
    void refreshActiveTab();
    void consumePendingChatSelection().then((sel) => {
      if (sel?.text) {
        setPendingSelection(sel);
        setPanelTab('xray');
      }
    });

    const onStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string
    ) => {
      if (area === 'local' && changes[SETTINGS_KEY]) {
        void getSettings().then(setSettings);
      }
    };
    const onTabActivated = () => void refreshActiveTab();
    const onTabUpdated = (_tabId: number, changeInfo: chrome.tabs.TabChangeInfo) => {
      if (changeInfo.url || changeInfo.status === 'complete' || changeInfo.title) {
        void refreshActiveTab();
      }
    };
    const onRuntimeMessage = (msg: { type?: string; text?: string; sourceUrl?: string; block?: CapturedBlockData }) => {
      if (msg?.type === 'PENDING_SELECTION_READY' && msg.text) {
        setPendingSelection({
          text: msg.text,
          sourceUrl: msg.sourceUrl ?? '',
          timestamp: Date.now(),
        });
        setPanelTab('xray');
        void consumePendingChatSelection();
      } else if (msg?.type === 'BLOCK_CAPTURED' && msg.block) {
        setCapturedBlock(msg.block);
        setPanelTab('clipper');
      }
    };

    chrome.storage.onChanged.addListener(onStorageChange);
    chrome.tabs.onActivated.addListener(onTabActivated);
    chrome.tabs.onUpdated.addListener(onTabUpdated);
    chrome.runtime.onMessage.addListener(onRuntimeMessage);

    return () => {
      chrome.storage.onChanged.removeListener(onStorageChange);
      chrome.tabs.onActivated.removeListener(onTabActivated);
      chrome.tabs.onUpdated.removeListener(onTabUpdated);
      chrome.runtime.onMessage.removeListener(onRuntimeMessage);
    };
  }, [refreshActiveTab]);

  // Apply light/dark theme class on <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', settings.theme === 'dark');
  }, [settings.theme]);

  const handleUpdateSettings = async (patch: Partial<ExtensionSettings>) => {
    const next = await saveSettings(patch);
    setSettings(next);
  };

  const activeDomain = getHostname(activeTab?.url);
  const protectedPage = isProtectedUrl(activeTab?.url);

  const hasActiveKey =
    settings.provider === 'gemini'
      ? Boolean(settings.geminiApiKey.trim())
      : settings.provider === 'openai'
        ? Boolean(settings.openaiApiKey.trim())
        : Boolean(settings.groqApiKey.trim());

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Compact Top Header */}
      <header
        className="px-3 py-2.5 border-b flex items-center justify-between gap-2 shrink-0"
        style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <div
            className="w-6 h-6 rounded-md shrink-0 flex items-center justify-center border"
            style={{ background: '#18181b', borderColor: '#323640' }}
            aria-hidden="true"
          >
            <span className="w-2.5 h-2.5 rounded-full" style={{ background: '#e86f52' }} />
          </div>
          <div className="min-w-0">
            <h1 className="text-[13.5px] font-bold leading-tight m-0 truncate">SiteRay</h1>
            <div className="text-[10.5px] truncate" style={{ color: 'var(--muted)' }}>
              {protectedPage
                ? 'Защищённая вкладка'
                : activeDomain || 'Нет активного сайта'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setPanelTab('settings')}
            className="text-[10.5px] font-semibold px-2 py-1 rounded border"
            style={{
              borderColor: hasActiveKey ? 'var(--border)' : 'var(--bad-ink)',
              background: hasActiveKey ? 'var(--surface-alt)' : 'var(--bad-bg)',
              color: hasActiveKey ? 'var(--ink)' : 'var(--bad-ink)',
            }}
            title="Настройки LLM-провайдера"
          >
            {formatProviderName(settings.provider)}
            {!hasActiveKey ? ' · нет ключа' : ''}
          </button>

          <button
            type="button"
            onClick={() =>
              void handleUpdateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })
            }
            className="sr-btn-secondary !p-1.5"
            aria-label={settings.theme === 'dark' ? 'Включить светлую тему' : 'Включить тёмную тему'}
            title={settings.theme === 'dark' ? 'Светлая тема' : 'Тёмная тема'}
          >
            {settings.theme === 'dark' ? (
              <Sun size={14} aria-hidden="true" />
            ) : (
              <Moon size={14} aria-hidden="true" />
            )}
          </button>
        </div>
      </header>

      {/* Navigation Tabs */}
      <nav
        aria-label="Разделы SiteRay"
        className="grid grid-cols-4 border-b shrink-0"
        style={{ background: 'var(--surface)', borderColor: 'var(--border)' }}
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = panelTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setPanelTab(item.id)}
              className="flex flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium border-b-2 transition-colors"
              style={{
                borderBottomColor: active ? 'var(--accent)' : 'transparent',
                color: active ? 'var(--accent)' : 'var(--muted)',
                background: active ? 'var(--accent-soft)' : 'transparent',
              }}
            >
              <Icon size={14} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active Workspace */}
      <main className="flex-1 min-h-0 overflow-hidden">
        {panelTab === 'xray' && (
          <XRayChatTab
            activeTab={activeTab}
            pendingSelection={pendingSelection}
            onConsumePendingSelection={() => setPendingSelection(null)}
          />
        )}
        {panelTab === 'compare' && <CompareTab />}
        {panelTab === 'clipper' && (
          <ClipperTab
            activeTab={activeTab}
            settings={settings}
            capturedBlock={capturedBlock}
            onBlockChange={setCapturedBlock}
          />
        )}
        {panelTab === 'settings' && (
          <SettingsTab
            settings={settings}
            activeTabUrl={activeTab?.url}
            onUpdateSettings={handleUpdateSettings}
          />
        )}
      </main>
    </div>
  );
}
