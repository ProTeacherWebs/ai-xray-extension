import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/shared/storage';
import { runTextLLM, runVisionLLM, VisionError } from '../../src/background/llm/router';

describe('LLM router', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('falls back from Gemini to Groq for text tasks when enabled', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('generativelanguage')) {
        return new Response(JSON.stringify({ error: { message: 'rate limit' } }), { status: 429 });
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
        groqApiKey: 'groq-key',
      },
      { userPrompt: 'Привет' }
    );

    expect(res.provider).toBe('groq');
    expect(res.fallbackFrom).toBe('gemini');
    expect(res.text).toBe('Ответ от Groq');
  });

  it('NEVER falls back to Groq in strict Vision mode', async () => {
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
