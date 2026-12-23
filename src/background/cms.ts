import type { CmsImportPayload, CmsImportResponse, ExtensionSettings } from '../shared/types';

export async function importBlockToCms(
  settings: ExtensionSettings,
  payload: CmsImportPayload
): Promise<CmsImportResponse> {
  const baseUrl = (settings.cmsUrl || 'http://localhost:3000').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(baseUrl)) {
    return {
      ok: false,
      status: 0,
      error: 'Укажите корректный URL вашей CMS (начинается с http:// или https://).',
    };
  }

  const endpoint = `${baseUrl}/api/blocks/import`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (settings.cmsToken.trim()) {
    headers.Authorization = `Bearer ${settings.cmsToken.trim()}`;
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        name: payload.name,
        category: payload.category,
        sourceUrl: payload.sourceUrl,
        previewImage: payload.previewImage,
        html: payload.html,
        designPrompt: payload.designPrompt,
        fields: {
          ru: payload.fields.ru ?? {},
          uz: payload.fields.uz ?? {},
        },
      }),
    });

    const rawText = await res.text().catch(() => '');
    let data: unknown = undefined;
    try {
      data = rawText ? JSON.parse(rawText) : undefined;
    } catch {
      data = rawText;
    }

    if (!res.ok) {
      const serverMessage =
        data && typeof data === 'object' && 'error' in data
          ? String((data as { error: unknown }).error)
          : rawText.slice(0, 200);
      return {
        ok: false,
        status: res.status,
        data,
        error: `CMS вернула ошибку HTTP ${res.status}${serverMessage ? `: ${serverMessage}` : ''}`,
      };
    }

    return { ok: true, status: res.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      error: `Не удалось подключиться к CMS (${endpoint}): ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
