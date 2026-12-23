import type { BlockRect } from '../shared/types';

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function captureVisibleTabWithRetry(windowId: number): Promise<string> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await chrome.tabs.captureVisibleTab(windowId, { format: 'png' });
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (/MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND|quota/i.test(msg) && attempt < 2) {
        await delay(320 + attempt * 180);
        continue;
      }
      throw err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return `data:${blob.type || 'image/jpeg'};base64,${btoa(binary)}`;
}

async function cropPngToJpegDataUrl(pngDataUrl: string, rect: BlockRect): Promise<string> {
  const res = await fetch(pngDataUrl);
  const pngBlob = await res.blob();
  const bitmap = await createImageBitmap(pngBlob);

  try {
    const dpr = rect.dpr > 0 ? rect.dpr : 1;
    const rawX = Math.round(rect.x * dpr);
    const rawY = Math.round(rect.y * dpr);
    const rawW = Math.round(rect.width * dpr);
    const rawH = Math.round(rect.height * dpr);

    const sx = Math.max(0, Math.min(rawX, bitmap.width - 1));
    const sy = Math.max(0, Math.min(rawY, bitmap.height - 1));
    const sw = Math.max(1, Math.min(rawW, bitmap.width - sx));
    const sh = Math.max(1, Math.min(rawH, bitmap.height - sy));

    const maxOutWidth = 1280;
    const scale = sw > maxOutWidth ? maxOutWidth / sw : 1;
    const outW = Math.max(1, Math.round(sw * scale));
    const outH = Math.max(1, Math.round(sh * scale));

    const canvas = new OffscreenCanvas(outW, outH);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Не удалось инициализировать OffscreenCanvas для обрезки скриншота.');
    }
    ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, outW, outH);

    const jpegBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.82 });
    return await blobToDataUrl(jpegBlob);
  } finally {
    bitmap.close();
  }
}

export async function captureAndCropBlock(
  windowId: number,
  rect: BlockRect,
  captureMotion: boolean
): Promise<string[]> {
  const frames: string[] = [];
  const totalFrames = captureMotion ? 3 : 1;

  for (let i = 0; i < totalFrames; i++) {
    if (i > 0) {
      await delay(350);
    }
    const pngDataUrl = await captureVisibleTabWithRetry(windowId);
    const cropped = await cropPngToJpegDataUrl(pngDataUrl, rect);
    frames.push(cropped);
  }

  return frames;
}
