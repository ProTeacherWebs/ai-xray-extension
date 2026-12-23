export type LLMProvider = 'gemini' | 'openai' | 'groq';
export type GeminiModel = 'gemini-2.5-flash' | 'gemini-3.1-flash-lite';
export type OpenAIModel = 'gpt-4o-mini' | 'gpt-4.1-mini' | 'gpt-4o';
export type GroqModel = 'openai/gpt-oss-120b';

export function formatProviderName(provider: LLMProvider): string {
  switch (provider) {
    case 'gemini':
      return 'Gemini';
    case 'openai':
      return 'OpenAI GPT';
    case 'groq':
      return 'Groq';
  }
}
export type TranslateLang = 'RU' | 'UZ' | 'EN';
export type SelectionActionType = 'explain' | 'translate' | 'catch' | 'to-chat';
export type ThemeMode = 'light' | 'dark';
export type BlockCategory =
  | 'hero'
  | 'features'
  | 'pricing'
  | 'testimonials'
  | 'cta'
  | 'footer'
  | 'custom';

export interface CustomApiBaseUrls {
  gemini?: string;
  openai?: string;
  groq?: string;
}

export interface ExtensionSettings {
  provider: LLMProvider;
  autoFallback: boolean;
  geminiApiKey: string;
  geminiModel: GeminiModel;
  openaiApiKey: string;
  openaiModel: OpenAIModel;
  groqApiKey: string;
  groqModel: GroqModel;
  selectionMenuEnabled: boolean;
  disabledDomains: string[];
  defaultTranslateLang: TranslateLang;
  theme: ThemeMode;
  cmsUrl: string;
  cmsToken: string;
  customApiBaseUrls: CustomApiBaseUrls;
}

export interface ExtractedTable {
  headers: string[];
  rows: string[][];
  markdown: string;
}

export interface ExtractedPage {
  url: string;
  title: string;
  domain: string;
  headings: string[];
  prices: string[];
  tables: ExtractedTable[];
  text: string;
  charCount: number;
  extractedAt: number;
}

export interface XRayFact {
  text: string;
  quote?: string;
}

export interface XRayRisk {
  title: string;
  description: string;
  severity: 'high' | 'medium' | 'low';
  quote?: string;
}

export interface XRayResult {
  summary: string;
  keyFacts: XRayFact[];
  risks: XRayRisk[];
  provider: LLMProvider;
  fallbackFrom?: LLMProvider;
  generatedAt: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: string[];
  provider?: LLMProvider;
  fallbackFrom?: LLMProvider;
  createdAt: number;
  error?: string;
}

export interface StoredPageState {
  url: string;
  title: string;
  xray?: XRayResult;
  messages: ChatMessage[];
  updatedAt: number;
}

export interface OpenTabInfo {
  id: number;
  windowId: number;
  title: string;
  url: string;
  domain: string;
  favIconUrl?: string;
  active: boolean;
  isProtected: boolean;
  protectedReason?: string;
}

export interface ComparisonRow {
  criterion: string;
  category: 'price' | 'specs' | 'pros' | 'cons' | 'nuances';
  values: string[];
  bestTabIndex: number | null;
}

export interface ComparisonTabSummary {
  tabId: number;
  title: string;
  domain: string;
  url: string;
  favIconUrl?: string;
}

export interface ComparisonResult {
  title: string;
  goal?: string;
  tabs: ComparisonTabSummary[];
  rows: ComparisonRow[];
  verdict: {
    winnerTabIndex: number | null;
    winnerLabel: string;
    summary: string;
    reasoning: string[];
  };
  provider: LLMProvider;
  fallbackFrom?: LLMProvider;
  generatedAt: number;
}

export interface CapturedWebAnimation {
  target: string;
  animationName: string;
  durationMs: number;
  delayMs: number;
  easing: string;
  iterations: string;
  keyframes: Record<string, unknown>[];
}

export interface CapturedTransition {
  target: string;
  transition: string;
}

export interface CapturedKeyframeRule {
  name: string;
  cssText: string;
}

export interface CapturedHoverRule {
  selector: string;
  properties: Record<string, string>;
}

export interface CapturedAnimationData {
  webAnimations: CapturedWebAnimation[];
  transitions: CapturedTransition[];
  keyframes: CapturedKeyframeRule[];
  hoverRules: CapturedHoverRule[];
}

export interface CapturedStyleSnapshot {
  effectiveBackground: string;
  effectiveBackgroundSource: string;
  theme: 'dark' | 'light';
  textColor: string;
  borderColor: string;
  accentColor: string;
  palette: string[];
  fonts: {
    headingFamily: string;
    headingSize: string;
    headingWeight: string;
    bodyFamily: string;
    bodySize: string;
    bodyWeight: string;
  };
  layout: {
    display: string;
    gridTemplateColumns: string;
    gap: string;
    padding: string;
    maxWidth: string;
    borderRadius: string;
  };
  cardStyles: string[];
  buttonStyles: string[];
}

export interface BlockRect {
  x: number;
  y: number;
  width: number;
  height: number;
  dpr: number;
}

export interface CapturedBlockData {
  id: string;
  sourceUrl: string;
  sourceTitle: string;
  tagName: string;
  selector: string;
  rect: BlockRect;
  captureMotion: boolean;
  screenshots: string[]; // 1 or 3 JPEG base64 data URLs
  skeletonHtml: string;
  images: string[]; // up to 10 absolute URLs
  styles: CapturedStyleSnapshot;
  animations: CapturedAnimationData;
  capturedAt: number;
}

export interface BlockFields {
  ru: Record<string, string>;
  uz: Record<string, string>;
}

export interface GeneratedBlockResult {
  name: string;
  category: BlockCategory;
  html: string;
  fields: BlockFields;
  generatedAt: number;
}

export interface CmsImportPayload {
  name: string;
  category: BlockCategory;
  sourceUrl: string;
  previewImage: string;
  html: string;
  designPrompt: string;
  fields: BlockFields;
}

export interface CmsImportResponse {
  ok: boolean;
  status: number;
  data?: unknown;
  error?: string;
}

export interface SelectionActionRequest {
  type: 'SELECTION_ACTION';
  action: Exclude<SelectionActionType, 'to-chat'>;
  text: string;
  lang?: TranslateLang;
  pageUrl?: string;
}

export interface SelectionActionResponse {
  ok: boolean;
  text?: string;
  provider?: LLMProvider;
  fallbackFrom?: LLMProvider;
  error?: string;
}

export interface PendingChatSelection {
  text: string;
  sourceUrl: string;
  timestamp: number;
}

export interface ProviderTestResult {
  ok: boolean;
  latencyMs: number;
  model: string;
  error?: string;
}

export type ChatPortOutgoing =
  | { type: 'START_CHAT'; pageUrl: string; pageContent: ExtractedPage; history: ChatMessage[]; question: string }
  | { type: 'ABORT_CHAT' };

export type ChatPortIncoming =
  | { type: 'DELTA'; chunk: string }
  | { type: 'DONE'; cleanText: string; citations: string[]; provider: LLMProvider; fallbackFrom?: LLMProvider }
  | { type: 'ERROR'; error: string }
  | { type: 'ABORTED' };
