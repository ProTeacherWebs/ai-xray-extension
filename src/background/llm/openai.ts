import type { ChatMessage, OpenAIModel } from '../../shared/types';

export const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

export interface OpenAITextRequest {
  apiKey: string;
  model: OpenAIModel;
  systemPrompt?: string;
  userPrompt: string;
  jsonMode?: boolean;
  temperature?: number;
  baseUrl?: string;
  signal?: AbortSignal;
}

export interface OpenAIVisionRequest {
  apiKey: string;
  model: OpenAIModel;
  systemPrompt?: string;
  userPrompt: string;
  imagesBase64: string[];
  jsonMode?: boolean;
  temperature?: number;
  baseUrl?: string;
  signal?: AbortSignal;
}

export interface OpenAIStreamRequest {
  apiKey: string;
  model: OpenAIModel;
  systemPrompt: string;
  messages: ChatMessage[];
  temperature?: number;
  baseUrl?: string;
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
}

function normalizeBaseUrl(baseUrl?: string): string {
  const trimmed = (baseUrl ?? '').trim().replace(/\/+$/, '');
  return trimmed || DEFAULT_OPENAI_BASE_URL;
}

function normalizeDataUrl(input: string): string {
  if (input.startsWith('data:')) {
    return input;
  }
  return `data:image/jpeg;base64,${input}`;
}

async function readOpenAIError(res: Response): Promise<string> {
  const raw = await res.text().catch(() => '');
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed.error?.message) {
      return `OpenAI HTTP ${res.status}: ${parsed.error.message}`;
    }
  } catch {
    // ignore parse error
  }
  return `OpenAI HTTP ${res.status}${raw ? `: ${raw.slice(0, 240)}` : ''}`;
}

export async function callOpenAIText(req: OpenAITextRequest): Promise<string> {
  if (!req.apiKey.trim()) {
    throw new Error('Не указан API-ключ OpenAI (GPT).');
  }

  const url = `${normalizeBaseUrl(req.baseUrl)}/chat/completions`;
  const messages: Array<{ role: string; content: string }> = [];
  if (req.systemPrompt) {
    messages.push({ role: 'system', content: req.systemPrompt });
  }
  messages.push({ role: 'user', content: req.userPrompt });

  const body: Record<string, unknown> = {
    model: req.model,
    messages,
    temperature: req.temperature ?? 0.3,
  };
  if (req.jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${req.apiKey.trim()}`,
    },
    body: JSON.stringify(body),
    signal: req.signal,
  });

  if (!res.ok) {
    throw new Error(await readOpenAIError(res));
  }

  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = json.choices?.[0]?.message?.content ?? '';
  if (!text.trim()) {
    throw new Error('OpenAI вернул пустой ответ.');
  }
  return text;
}

export async function callOpenAIVision(req: OpenAIVisionRequest): Promise<string> {
  if (!req.apiKey.trim()) {
    throw new Error('Не указан API-ключ OpenAI (GPT) для Vision-анализа.');
  }
  if (req.imagesBase64.length === 0) {
    throw new Error('Отсутствуют скриншоты блока для анализа через OpenAI Vision.');
  }

  const url = `${normalizeBaseUrl(req.baseUrl)}/chat/completions`;
  const content: Array<Record<string, unknown>> = [
    ...req.imagesBase64.map((img) => ({
      type: 'image_url',
      image_url: { url: normalizeDataUrl(img) },
    })),
    { type: 'text', text: req.userPrompt },
  ];

  const messages: Array<Record<string, unknown>> = [];
  if (req.systemPrompt) {
    messages.push({ role: 'system', content: req.systemPrompt });
  }
  messages.push({ role: 'user', content });

  const body: Record<string, unknown> = {
    model: req.model,
    messages,
    temperature: req.temperature ?? 0.2,
  };
  if (req.jsonMode) {
    body.response_format = { type: 'json_object' };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${req.apiKey.trim()}`,
    },
    body: JSON.stringify(body),
    signal: req.signal,
  });

  if (!res.ok) {
    throw new Error(await readOpenAIError(res));
  }

  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = json.choices?.[0]?.message?.content ?? '';
  if (!text.trim()) {
    throw new Error('OpenAI Vision вернул пустой ответ.');
  }
  return text;
}

export async function streamOpenAIChat(req: OpenAIStreamRequest): Promise<string> {
  if (!req.apiKey.trim()) {
    throw new Error('Не указан API-ключ OpenAI (GPT).');
  }

  const url = `${normalizeBaseUrl(req.baseUrl)}/chat/completions`;
  const messages = [
    { role: 'system', content: req.systemPrompt },
    ...req.messages.map((m) => ({
      role: m.role === 'assistant' ? 'assistant' : 'user',
      content: m.content,
    })),
  ];

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${req.apiKey.trim()}`,
    },
    body: JSON.stringify({
      model: req.model,
      messages,
      temperature: req.temperature ?? 0.25,
      stream: true,
    }),
    signal: req.signal,
  });

  if (!res.ok) {
    throw new Error(await readOpenAIError(res));
  }
  if (!res.body) {
    throw new Error('Браузер не вернул поток данных от OpenAI.');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';

  const processLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) return;
    const dataStr = trimmed.slice(5).trim();
    if (!dataStr || dataStr === '[DONE]') return;
    try {
      const parsed = JSON.parse(dataStr) as {
        choices?: Array<{ delta?: { content?: string } }>;
      };
      const delta = parsed.choices?.[0]?.delta?.content ?? '';
      if (delta) {
        fullText += delta;
        req.onDelta(delta);
      }
    } catch {
      // ignore partial or keep-alive line
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      processLine(line);
    }
  }
  if (buffer.trim()) {
    processLine(buffer);
  }

  return fullText;
}

export async function testOpenAIKey(params: {
  apiKey: string;
  model: OpenAIModel;
  baseUrl?: string;
}): Promise<{ ok: boolean; latencyMs: number; model: string; error?: string }> {
  const started = Date.now();
  try {
    await callOpenAIText({
      apiKey: params.apiKey,
      model: params.model,
      userPrompt: 'Ответь одним словом: OK',
      temperature: 0,
      baseUrl: params.baseUrl,
    });
    return { ok: true, latencyMs: Date.now() - started, model: params.model };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      model: params.model,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
