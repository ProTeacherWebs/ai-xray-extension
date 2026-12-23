import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/shared/storage';
import { runTextLLM, runVisionLLM, VisionError } from '../../src/background/llm/router';

describe('LLM router (Gemini + OpenAI GPT + Groq)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('falls back from Gemini to OpenAI GPT for text tasks when enabled', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('generativelanguage')) {
        return new Response(JSON.stringify({ error: { message: 'rate limit' } }), { status: 429 });
      }
      if (url.includes('api.openai.com')) {
        return new Response(
          JSON.stringify({ choices: [{ message: { content: 'Ответ от OpenAI GPT' } }] }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'Ответ от Groq' } }] }),
        { status: 200 }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await runTextLLM(
      {
        ...DEFAULT_SETTINGS,
        provider: 'gemini',
        autoFallback: true,
        geminiApiKey: 'gem-key',
        openaiApiKey: 'sk-test-key',
        groqApiKey: 'groq-key',
      },
      { userPrompt: 'Привет' }
    );

    expect(res.provider).toBe('openai');
    expect(res.fallbackFrom).toBe('gemini');
    expect(res.text).toBe('Ответ от OpenAI GPT');
  });

  it('cascades across all 3 providers (Gemini -> OpenAI -> Groq) when first two fail', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('generativelanguage')) {
        return new Response(JSON.stringify({ error: { message: 'rate limit' } }), { status: 429 });
      }
      if (url.includes('api.openai.com')) {
        return new Response(JSON.stringify({ error: { message: 'server error' } }), { status: 500 });
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: 'Ответ от Groq' } }] }),
        { status: 200 }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await runTextLLM(
      {
        ...DEFAULT_SETTINGS,
        provider: 'gemini',
        autoFallback: true,
        geminiApiKey: 'gem-key',
        openaiApiKey: 'sk-test-key',
        groqApiKey: 'groq-key',
      },
      { userPrompt: 'Привет' }
    );

    expect(res.provider).toBe('groq');
    expect(res.fallbackFrom).toBe('gemini');
    expect(res.text).toBe('Ответ от Groq');
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('falls back from Gemini Vision to OpenAI Vision when Gemini fails', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('generativelanguage')) {
        return new Response(JSON.stringify({ error: { message: 'vision down' } }), { status: 503 });
      }
      return new Response(
        JSON.stringify({ choices: [{ message: { content: '{"name":"OK"}' } }] }),
        { status: 200 }
      );
    });
    vi.stubGlobal('fetch', fetchMock);

    const res = await runVisionLLM(
      {
        ...DEFAULT_SETTINGS,
        provider: 'gemini',
        autoFallback: true,
        geminiApiKey: 'gem-key',
        openaiApiKey: 'sk-test-key',
        groqApiKey: 'groq-key',
      },
      {
        userPrompt: 'Воссоздай блок',
        imagesBase64: ['data:image/jpeg;base64,AAAA'],
      }
    );

    expect(res.provider).toBe('openai');
    expect(res.fallbackFrom).toBe('gemini');
    expect(res.text).toBe('{"name":"OK"}');
  });

  it('NEVER falls back to Groq in strict Vision mode when Vision providers fail', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) => {
      return new Response(JSON.stringify({ error: { message: 'vision unavailable' } }), { status: 503 });
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      runVisionLLM(
        {
          ...DEFAULT_SETTINGS,
          provider: 'gemini',
          autoFallback: true,
          geminiApiKey: 'gem-key',
          openaiApiKey: '',
          groqApiKey: 'groq-key',
        },
        {
          userPrompt: 'Воссоздай блок',
          imagesBase64: ['data:image/jpeg;base64,AAAA'],
        }
      )
    ).rejects.toBeInstanceOf(VisionError);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('generativelanguage');
  });
});
