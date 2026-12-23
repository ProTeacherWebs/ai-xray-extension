import type { ChatMessage, ExtensionSettings, LLMProvider } from '../../shared/types';
import { callGeminiText, callGeminiVision, streamGeminiChat } from './gemini';
import { callGroqText, streamGroqChat } from './groq';

export interface TextLLMRequest {
  systemPrompt?: string;
  userPrompt: string;
  jsonMode?: boolean;
  temperature?: number;
  signal?: AbortSignal;
}

export interface TextLLMResponse {
  text: string;
  provider: LLMProvider;
  fallbackFrom?: LLMProvider;
}

export interface StreamChatRequest {
  systemPrompt: string;
  messages: ChatMessage[];
  temperature?: number;
  signal?: AbortSignal;
}

export interface VisionLLMRequest {
  systemPrompt?: string;
  userPrompt: string;
  imagesBase64: string[];
  jsonMode?: boolean;
  temperature?: number;
  signal?: AbortSignal;
}

export class VisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VisionError';
  }
}

function hasKey(settings: ExtensionSettings, provider: LLMProvider): boolean {
  return provider === 'gemini'
    ? Boolean(settings.geminiApiKey.trim())
    : Boolean(settings.groqApiKey.trim());
}

function alternateProvider(provider: LLMProvider): LLMProvider {
  return provider === 'gemini' ? 'groq' : 'gemini';
}

function invokeText(
  settings: ExtensionSettings,
  provider: LLMProvider,
  req: TextLLMRequest
): Promise<string> {
  if (provider === 'gemini') {
    return callGeminiText({
      apiKey: settings.geminiApiKey,
      model: settings.geminiModel,
      systemPrompt: req.systemPrompt,
      userPrompt: req.userPrompt,
      responseMimeType: req.jsonMode ? 'application/json' : 'text/plain',
      temperature: req.temperature,
      baseUrl: settings.customApiBaseUrls.gemini,
      signal: req.signal,
    });
  }
  return callGroqText({
    apiKey: settings.groqApiKey,
    model: settings.groqModel,
    systemPrompt: req.systemPrompt,
    userPrompt: req.userPrompt,
    jsonMode: req.jsonMode,
    temperature: req.temperature,
    baseUrl: settings.customApiBaseUrls.groq,
    signal: req.signal,
  });
}

export async function runTextLLM(
  settings: ExtensionSettings,
  req: TextLLMRequest
): Promise<TextLLMResponse> {
  const primary = settings.provider;
  const secondary = alternateProvider(primary);

  let primaryError: Error | null = null;
  if (hasKey(settings, primary)) {
    try {
      const text = await invokeText(settings, primary, req);
      return { text, provider: primary };
    } catch (err) {
      if (req.signal?.aborted) throw err;
      primaryError = err instanceof Error ? err : new Error(String(err));
    }
  } else {
    primaryError = new Error(
      primary === 'gemini' ? 'Не указан API-ключ Gemini.' : 'Не указан API-ключ Groq.'
    );
  }

  if (settings.autoFallback && hasKey(settings, secondary)) {
    const text = await invokeText(settings, secondary, req);
    return { text, provider: secondary, fallbackFrom: primary };
  }

  if (!hasKey(settings, primary) && !hasKey(settings, secondary)) {
    throw new Error('Добавьте API-ключ Gemini или Groq во вкладке «Настройки».');
  }

  throw primaryError;
}

export async function streamChatLLM(
  settings: ExtensionSettings,
  req: StreamChatRequest,
  onDelta: (chunk: string) => void
): Promise<TextLLMResponse> {
  const primary = settings.provider;
  const secondary = alternateProvider(primary);

  const invokeStream = async (provider: LLMProvider): Promise<string> => {
    let emitted = false;
    const wrappedDelta = (chunk: string) => {
      emitted = true;
      onDelta(chunk);
    };
    try {
      if (provider === 'gemini') {
        return await streamGeminiChat({
          apiKey: settings.geminiApiKey,
          model: settings.geminiModel,
          systemPrompt: req.systemPrompt,
          messages: req.messages,
          temperature: req.temperature,
          baseUrl: settings.customApiBaseUrls.gemini,
          signal: req.signal,
          onDelta: wrappedDelta,
        });
      }
      return await streamGroqChat({
        apiKey: settings.groqApiKey,
        model: settings.groqModel,
        systemPrompt: req.systemPrompt,
        messages: req.messages,
        temperature: req.temperature,
        baseUrl: settings.customApiBaseUrls.groq,
        signal: req.signal,
        onDelta: wrappedDelta,
      });
    } catch (err) {
      // Tag whether any content was already streamed so we do not double-stream on fallback
      const wrapped = err instanceof Error ? err : new Error(String(err));
      (wrapped as Error & { emitted?: boolean }).emitted = emitted;
      throw wrapped;
    }
  };

  let primaryError: (Error & { emitted?: boolean }) | null = null;
  if (hasKey(settings, primary)) {
    try {
      const text = await invokeStream(primary);
      return { text, provider: primary };
    } catch (err) {
      if (req.signal?.aborted) throw err;
      primaryError = err instanceof Error ? (err as Error & { emitted?: boolean }) : new Error(String(err));
      if (primaryError.emitted) {
        throw primaryError;
      }
    }
  } else {
    primaryError = new Error(
      primary === 'gemini' ? 'Не указан API-ключ Gemini.' : 'Не указан API-ключ Groq.'
    );
  }

  if (settings.autoFallback && hasKey(settings, secondary)) {
    const text = await invokeStream(secondary);
    return { text, provider: secondary, fallbackFrom: primary };
  }

  if (!hasKey(settings, primary) && !hasKey(settings, secondary)) {
    throw new Error('Добавьте API-ключ Gemini или Groq во вкладке «Настройки».');
  }

  throw primaryError;
}

/**
 * STRICT Vision mode: ALWAYS uses Gemini Vision with screenshots.
 * Never falls back to Groq or text-only models.
 */
export async function runVisionLLM(
  settings: ExtensionSettings,
  req: VisionLLMRequest
): Promise<{ text: string; provider: 'gemini' }> {
  if (!settings.geminiApiKey.trim()) {
    throw new VisionError(
      'Для анализа скриншотов и генерации блока нужен API-ключ Gemini. Откройте «Настройки» и добавьте ключ Gemini (резервный переход на текстовую модель отключён).'
    );
  }
  if (!req.imagesBase64 || req.imagesBase64.length === 0) {
    throw new VisionError('Не удалось получить скриншоты блока. Повторите захват элемента на странице.');
  }

  try {
    const text = await callGeminiVision({
      apiKey: settings.geminiApiKey,
      model: settings.geminiModel,
      systemPrompt: req.systemPrompt,
      userPrompt: req.userPrompt,
      imagesBase64: req.imagesBase64,
      responseMimeType: req.jsonMode ? 'application/json' : 'text/plain',
      temperature: req.temperature ?? 0.2,
      baseUrl: settings.customApiBaseUrls.gemini,
      signal: req.signal,
    });
    return { text, provider: 'gemini' };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new VisionError(`Ошибка Gemini Vision: ${message}`);
  }
}
