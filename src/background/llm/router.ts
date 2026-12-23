import {
  formatProviderName,
  type ChatMessage,
  type ExtensionSettings,
  type LLMProvider,
} from '../../shared/types';
import { callGeminiText, callGeminiVision, streamGeminiChat } from './gemini';
import { callGroqText, streamGroqChat } from './groq';
import { callOpenAIText, callOpenAIVision, streamOpenAIChat } from './openai';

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

export interface VisionLLMResponse {
  text: string;
  provider: 'gemini' | 'openai';
  fallbackFrom?: 'gemini' | 'openai';
}

export class VisionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VisionError';
  }
}

const ALL_TEXT_PROVIDERS: LLMProvider[] = ['gemini', 'openai', 'groq'];
const VISION_PROVIDERS: Array<'gemini' | 'openai'> = ['gemini', 'openai'];

function hasKey(settings: ExtensionSettings, provider: LLMProvider): boolean {
  switch (provider) {
    case 'gemini':
      return Boolean(settings.geminiApiKey.trim());
    case 'openai':
      return Boolean(settings.openaiApiKey.trim());
    case 'groq':
      return Boolean(settings.groqApiKey.trim());
  }
}

function buildTextOrder(primary: LLMProvider, autoFallback: boolean): LLMProvider[] {
  if (!autoFallback) return [primary];
  return [primary, ...ALL_TEXT_PROVIDERS.filter((p) => p !== primary)];
}

function buildVisionOrder(primary: LLMProvider, autoFallback: boolean): Array<'gemini' | 'openai'> {
  if (primary === 'openai') {
    return autoFallback ? ['openai', 'gemini'] : ['openai'];
  }
  // Default Vision priority is Gemini, then OpenAI GPT if autoFallback is enabled
  return autoFallback ? ['gemini', 'openai'] : ['gemini'];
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
  if (provider === 'openai') {
    return callOpenAIText({
      apiKey: settings.openaiApiKey,
      model: settings.openaiModel,
      systemPrompt: req.systemPrompt,
      userPrompt: req.userPrompt,
      jsonMode: req.jsonMode,
      temperature: req.temperature,
      baseUrl: settings.customApiBaseUrls.openai,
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
  const order = buildTextOrder(primary, settings.autoFallback);
  const configured = order.filter((p) => hasKey(settings, p));

  if (configured.length === 0) {
    throw new Error('Добавьте API-ключ Gemini, OpenAI (GPT) или Groq во вкладке «Настройки».');
  }

  const errors: string[] = [];
  for (const provider of configured) {
    try {
      const text = await invokeText(settings, provider, req);
      return {
        text,
        provider,
        fallbackFrom: provider !== primary ? primary : undefined,
      };
    } catch (err) {
      if (req.signal?.aborted) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${formatProviderName(provider)}: ${msg}`);
    }
  }

  throw new Error(
    errors.length === 1
      ? errors[0]
      : `Ни один провайдер не ответил. ${errors.join(' | ')}`
  );
}

export async function streamChatLLM(
  settings: ExtensionSettings,
  req: StreamChatRequest,
  onDelta: (chunk: string) => void
): Promise<TextLLMResponse> {
  const primary = settings.provider;
  const order = buildTextOrder(primary, settings.autoFallback);
  const configured = order.filter((p) => hasKey(settings, p));

  if (configured.length === 0) {
    throw new Error('Добавьте API-ключ Gemini, OpenAI (GPT) или Groq во вкладке «Настройки».');
  }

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
      if (provider === 'openai') {
        return await streamOpenAIChat({
          apiKey: settings.openaiApiKey,
          model: settings.openaiModel,
          systemPrompt: req.systemPrompt,
          messages: req.messages,
          temperature: req.temperature,
          baseUrl: settings.customApiBaseUrls.openai,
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
      const wrapped = err instanceof Error ? err : new Error(String(err));
      (wrapped as Error & { emitted?: boolean }).emitted = emitted;
      throw wrapped;
    }
  };

  const errors: string[] = [];
  for (const provider of configured) {
    try {
      const text = await invokeStream(provider);
      return {
        text,
        provider,
        fallbackFrom: provider !== primary ? primary : undefined,
      };
    } catch (err) {
      if (req.signal?.aborted) throw err;
      const typed = (err instanceof Error ? err : new Error(String(err))) as Error & { emitted?: boolean };
      if (typed.emitted) {
        throw typed;
      }
      errors.push(`${formatProviderName(provider)}: ${typed.message}`);
    }
  }

  throw new Error(
    errors.length === 1
      ? errors[0]
      : `Ни один провайдер не ответил. ${errors.join(' | ')}`
  );
}

/**
 * STRICT Vision mode: uses ONLY Vision-capable providers (Gemini and OpenAI GPT).
 * Never falls back to text-only Groq.
 */
export async function runVisionLLM(
  settings: ExtensionSettings,
  req: VisionLLMRequest
): Promise<VisionLLMResponse> {
  if (!req.imagesBase64 || req.imagesBase64.length === 0) {
    throw new VisionError('Не удалось получить скриншоты блока. Повторите захват элемента на странице.');
  }

  const order = buildVisionOrder(settings.provider, settings.autoFallback);
  const configured = order.filter((p) => hasKey(settings, p));
  const fallbackCandidates =
    configured.length === 0 && settings.autoFallback
      ? VISION_PROVIDERS.filter((p) => hasKey(settings, p))
      : configured;

  if (fallbackCandidates.length === 0) {
    throw new VisionError(
      'Для анализа скриншотов и генерации блока нужен API-ключ Gemini или OpenAI (GPT). Добавьте ключ во вкладке «Настройки» (резервный переход на текстовую модель Groq отключён).'
    );
  }

  const primaryVision = fallbackCandidates[0];
  const errors: string[] = [];

  for (const provider of fallbackCandidates) {
    try {
      const text =
        provider === 'gemini'
          ? await callGeminiVision({
              apiKey: settings.geminiApiKey,
              model: settings.geminiModel,
              systemPrompt: req.systemPrompt,
              userPrompt: req.userPrompt,
              imagesBase64: req.imagesBase64,
              responseMimeType: req.jsonMode ? 'application/json' : 'text/plain',
              temperature: req.temperature ?? 0.2,
              baseUrl: settings.customApiBaseUrls.gemini,
              signal: req.signal,
            })
          : await callOpenAIVision({
              apiKey: settings.openaiApiKey,
              model: settings.openaiModel,
              systemPrompt: req.systemPrompt,
              userPrompt: req.userPrompt,
              imagesBase64: req.imagesBase64,
              jsonMode: req.jsonMode,
              temperature: req.temperature ?? 0.2,
              baseUrl: settings.customApiBaseUrls.openai,
              signal: req.signal,
            });

      return {
        text,
        provider,
        fallbackFrom: provider !== primaryVision ? primaryVision : undefined,
      };
    } catch (err) {
      if (req.signal?.aborted) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`${formatProviderName(provider)} Vision: ${msg}`);
    }
  }

  throw new VisionError(`Ошибка Vision-режима: ${errors.join(' | ')}`);
}
