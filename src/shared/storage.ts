import type { ExtensionSettings, PendingChatSelection, StoredPageState, CapturedBlockData } from './types';
import { normalizePageKey } from './url';

export const SETTINGS_KEY = 'siteray_settings_v1';
export const PAGE_STATES_KEY = 'siteray_pages_v1';
export const PENDING_SELECTION_KEY = 'siteray_pending_selection_v1';
export const LAST_CAPTURED_BLOCK_KEY = 'siteray_last_block_v1';
const MAX_STORED_PAGES = 30;

export const DEFAULT_SETTINGS: ExtensionSettings = {
  provider: 'gemini',
  autoFallback: true,
  geminiApiKey: '',
  geminiModel: 'gemini-2.5-flash',
  openaiApiKey: '',
  openaiModel: 'gpt-6-luna',
  groqApiKey: '',
  groqModel: 'openai/gpt-oss-120b',
  selectionMenuEnabled: true,
  disabledDomains: [],
  defaultTranslateLang: 'RU',
  theme: 'light',
  cmsUrl: 'http://localhost:3000',
  cmsToken: '',
  customApiBaseUrls: {},
};

export function mergeSettings(raw: Partial<ExtensionSettings> | undefined): ExtensionSettings {
  const validOpenAIModels = ['gpt-6-luna', 'gpt-5.6-luna'] as const;
  const openaiModel =
    raw?.openaiModel && validOpenAIModels.includes(raw.openaiModel)
      ? raw.openaiModel
      : DEFAULT_SETTINGS.openaiModel;

  return {
    ...DEFAULT_SETTINGS,
    ...(raw ?? {}),
    openaiModel,
    disabledDomains: Array.isArray(raw?.disabledDomains) ? raw.disabledDomains : [],
    customApiBaseUrls: {
      ...(raw?.customApiBaseUrls ?? {}),
    },
  };
}

export async function getSettings(): Promise<ExtensionSettings> {
  const result = await chrome.storage.local.get(SETTINGS_KEY);
  return mergeSettings(result[SETTINGS_KEY] as Partial<ExtensionSettings> | undefined);
}

export async function saveSettings(patch: Partial<ExtensionSettings>): Promise<ExtensionSettings> {
  const current = await getSettings();
  const next: ExtensionSettings = {
    ...current,
    ...patch,
    disabledDomains: patch.disabledDomains ?? current.disabledDomains,
    customApiBaseUrls: patch.customApiBaseUrls
      ? { ...current.customApiBaseUrls, ...patch.customApiBaseUrls }
      : current.customApiBaseUrls,
  };
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function getPageState(url: string): Promise<StoredPageState | null> {
  const key = normalizePageKey(url);
  if (!key) return null;
  const result = await chrome.storage.local.get(PAGE_STATES_KEY);
  const map = (result[PAGE_STATES_KEY] as Record<string, StoredPageState> | undefined) ?? {};
  return map[key] ?? null;
}

export async function savePageState(state: StoredPageState): Promise<void> {
  const key = normalizePageKey(state.url);
  if (!key) return;
  const result = await chrome.storage.local.get(PAGE_STATES_KEY);
  const map = (result[PAGE_STATES_KEY] as Record<string, StoredPageState> | undefined) ?? {};
  map[key] = { ...state, url: key, updatedAt: Date.now() };

  // Enforce LRU cap
  const entries = Object.entries(map).sort((a, b) => (b[1].updatedAt ?? 0) - (a[1].updatedAt ?? 0));
  const trimmed: Record<string, StoredPageState> = {};
  for (const [k, v] of entries.slice(0, MAX_STORED_PAGES)) {
    trimmed[k] = v;
  }
  await chrome.storage.local.set({ [PAGE_STATES_KEY]: trimmed });
}

export async function setPendingChatSelection(selection: PendingChatSelection | null): Promise<void> {
  if (!selection) {
    await chrome.storage.local.remove(PENDING_SELECTION_KEY);
    return;
  }
  await chrome.storage.local.set({ [PENDING_SELECTION_KEY]: selection });
}

export async function consumePendingChatSelection(): Promise<PendingChatSelection | null> {
  const result = await chrome.storage.local.get(PENDING_SELECTION_KEY);
  const item = result[PENDING_SELECTION_KEY] as PendingChatSelection | undefined;
  if (!item) return null;
  await chrome.storage.local.remove(PENDING_SELECTION_KEY);
  return item;
}

export async function saveLastCapturedBlock(block: CapturedBlockData | null): Promise<void> {
  if (!block) {
    await chrome.storage.local.remove(LAST_CAPTURED_BLOCK_KEY);
    return;
  }
  await chrome.storage.local.set({ [LAST_CAPTURED_BLOCK_KEY]: block });
}

export async function getLastCapturedBlock(): Promise<CapturedBlockData | null> {
  const result = await chrome.storage.local.get(LAST_CAPTURED_BLOCK_KEY);
  return (result[LAST_CAPTURED_BLOCK_KEY] as CapturedBlockData | undefined) ?? null;
}

export function isDomainEnabled(settings: ExtensionSettings, hostname: string): boolean {
  if (!settings.selectionMenuEnabled) return false;
  if (!hostname) return true;
  const normalized = hostname.replace(/^www\./, '').toLowerCase();
  return !settings.disabledDomains.some((d) => d.replace(/^www\./, '').toLowerCase() === normalized);
}
