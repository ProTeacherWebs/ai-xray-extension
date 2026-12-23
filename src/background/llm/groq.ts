import type { ChatMessage, GroqModel } from '../../shared/types';

export const DEFAULT_GROQ_BASE_URL = 'https://api.groq.com/openai/v1';

export interface GroqTextRequest {
  apiKey: string;
  model: GroqModel;
  systemPrompt?: string;
  userPrompt: string;
  jsonMode?: boolean;
  temperature?: number;
  baseUrl?: string;
  signal?: AbortSignal;
}

export interface GroqStreamRequest {
  apiKey: string;
  model: GroqModel;
  systemPrompt: string;
  messages: ChatMessage[];
  temperature?: number;
  baseUrl?: string;
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
}

function normalizeBaseUrl(baseUrl?: string): string {
  const trimmed = (baseUrl ?? '').trim().replace(/\/+$/, '');
  return trimmed || DEFAULT_GROQ_BASE_URL;
}

async function readGroqError(res: Response): Promise<string> {
  const raw = await res.text().catch(() => '');
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed.error?.message) {
      return `Groq HTTP ${res.status}: ${parsed.error.message}`;
    }
  } catch {
    // ignore parse error
  }
  return `Groq HTTP ${res.status}${raw ? `: ${raw.slice(0, 240)}` : ''}`;
}

export async function callGroqText(req: GroqTextRequest): Promise<string> {
  if (!req.apiKey.trim()) {
    throw new Error('Не указан API-ключ Groq.');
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
    throw new Error(await readGroqError(res));
  }

  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const text = json.choices?.[0]?.message?.content ?? '';
  if (!text.trim()) {
    throw new Error('Groq вернул пустой ответ.');
  }
  return text;
}

export async function streamGroqChat(req: GroqStreamRequest): Promise<string> {
  if (!req.apiKey.trim()) {
    throw new Error('Не указан API-ключ Groq.');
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
    throw new Error(await readGroqError(res));
  }
  if (!res.body) {
    throw new Error('Браузер не вернул поток данных от Groq.');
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
      // ignore keep-alive or partial frame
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

export async function testGroqKey(params: {
  apiKey: string;
  model: GroqModel;
  baseUrl?: string;
}): Promise<{ ok: boolean; latencyMs: number; model: string; error?: string }> {
  const started = Date.now();
  try {
    await callGroqText({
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
