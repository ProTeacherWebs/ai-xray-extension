import type { ChatMessage, GeminiModel } from '../../shared/types';

export const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

export interface GeminiTextRequest {
  apiKey: string;
  model: GeminiModel;
  systemPrompt?: string;
  userPrompt: string;
  responseMimeType?: 'text/plain' | 'application/json';
  temperature?: number;
  baseUrl?: string;
  signal?: AbortSignal;
}

export interface GeminiVisionRequest {
  apiKey: string;
  model: GeminiModel;
  systemPrompt?: string;
  userPrompt: string;
  imagesBase64: string[];
  responseMimeType?: 'text/plain' | 'application/json';
  temperature?: number;
  baseUrl?: string;
  signal?: AbortSignal;
}

export interface GeminiStreamRequest {
  apiKey: string;
  model: GeminiModel;
  systemPrompt: string;
  messages: ChatMessage[];
  temperature?: number;
  baseUrl?: string;
  signal?: AbortSignal;
  onDelta: (chunk: string) => void;
}

function normalizeBaseUrl(baseUrl?: string): string {
  const trimmed = (baseUrl ?? '').trim().replace(/\/+$/, '');
  return trimmed || DEFAULT_GEMINI_BASE_URL;
}

function stripDataUrlPrefix(input: string): { mimeType: string; data: string } {
  const match = input.match(/^data:([^;]+);base64,(.+)$/s);
  if (match) {
    return { mimeType: match[1], data: match[2] };
  }
  return { mimeType: 'image/jpeg', data: input };
}

function extractCandidateText(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return '';
  const candidates = (payload as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }).candidates;
  if (!Array.isArray(candidates) || candidates.length === 0) return '';
  const parts = candidates[0]?.content?.parts;
  if (!Array.isArray(parts)) return '';
  return parts.map((p) => p.text ?? '').join('');
}

async function readGeminiError(res: Response): Promise<string> {
  const raw = await res.text().catch(() => '');
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string } };
    if (parsed.error?.message) {
      return `Gemini HTTP ${res.status}: ${parsed.error.message}`;
    }
  } catch {
    // ignore json parse error
  }
  return `Gemini HTTP ${res.status}${raw ? `: ${raw.slice(0, 240)}` : ''}`;
}

export async function callGeminiText(req: GeminiTextRequest): Promise<string> {
  if (!req.apiKey.trim()) {
    throw new Error('Не указан API-ключ Gemini.');
  }
  const url = `${normalizeBaseUrl(req.baseUrl)}/models/${encodeURIComponent(req.model)}:generateContent?key=${encodeURIComponent(req.apiKey.trim())}`;
  const body: Record<string, unknown> = {
    contents: [{ role: 'user', parts: [{ text: req.userPrompt }] }],
    generationConfig: {
      temperature: req.temperature ?? 0.3,
      ...(req.responseMimeType ? { responseMimeType: req.responseMimeType } : {}),
    },
  };
  if (req.systemPrompt) {
    body.systemInstruction = { parts: [{ text: req.systemPrompt }] };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: req.signal,
  });

  if (!res.ok) {
    throw new Error(await readGeminiError(res));
  }

  const json = await res.json();
  const text = extractCandidateText(json);
  if (!text.trim()) {
    throw new Error('Gemini вернул пустой ответ.');
  }
  return text;
}

export async function callGeminiVision(req: GeminiVisionRequest): Promise<string> {
  if (!req.apiKey.trim()) {
    throw new Error('Для захвата и воссоздания блоков необходим API-ключ Gemini (Vision). Добавьте его в Настройках.');
  }
  if (req.imagesBase64.length === 0) {
    throw new Error('Отсутствуют скриншоты блока для анализа через Gemini Vision.');
  }

  const url = `${normalizeBaseUrl(req.baseUrl)}/models/${encodeURIComponent(req.model)}:generateContent?key=${encodeURIComponent(req.apiKey.trim())}`;
  const parts: Array<Record<string, unknown>> = req.imagesBase64.map((img) => {
    const parsed = stripDataUrlPrefix(img);
    return {
      inline_data: {
        mime_type: parsed.mimeType,
        data: parsed.data,
      },
    };
  });
  parts.push({ text: req.userPrompt });

  const body: Record<string, unknown> = {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      temperature: req.temperature ?? 0.2,
      ...(req.responseMimeType ? { responseMimeType: req.responseMimeType } : {}),
    },
  };
  if (req.systemPrompt) {
    body.systemInstruction = { parts: [{ text: req.systemPrompt }] };
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: req.signal,
  });

  if (!res.ok) {
    throw new Error(await readGeminiError(res));
  }

  const json = await res.json();
  const text = extractCandidateText(json);
  if (!text.trim()) {
    throw new Error('Gemini Vision вернул пустой ответ. Попробуйте повторить генерацию.');
  }
  return text;
}

export async function streamGeminiChat(req: GeminiStreamRequest): Promise<string> {
  if (!req.apiKey.trim()) {
    throw new Error('Не указан API-ключ Gemini.');
  }

  const url = `${normalizeBaseUrl(req.baseUrl)}/models/${encodeURIComponent(req.model)}:streamGenerateContent?alt=sse&key=${encodeURIComponent(req.apiKey.trim())}`;
  const contents = req.messages.map((m) => ({
    role: m.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.content }],
  }));

  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: req.systemPrompt }] },
      contents,
      generationConfig: { temperature: req.temperature ?? 0.25 },
    }),
    signal: req.signal,
  });

  if (!res.ok) {
    throw new Error(await readGeminiError(res));
  }
  if (!res.body) {
    throw new Error('Браузер не вернул поток данных от Gemini.');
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
      const parsed = JSON.parse(dataStr);
      const chunk = extractCandidateText(parsed);
      if (chunk) {
        fullText += chunk;
        req.onDelta(chunk);
      }
    } catch {
      // Ignore partial or malformed keep-alive chunk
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

export async function testGeminiKey(params: {
  apiKey: string;
  model: GeminiModel;
  baseUrl?: string;
}): Promise<{ ok: boolean; latencyMs: number; model: string; error?: string }> {
  const started = Date.now();
  try {
    await callGeminiText({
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
