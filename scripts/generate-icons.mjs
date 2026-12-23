import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const iconsDir = join(__dirname, '..', 'public', 'icons');
mkdirSync(iconsDir, { recursive: true });

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  const crcInput = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function blend(bg, fg, alpha) {
  const a = Math.max(0, Math.min(1, alpha));
  return [
    Math.round(bg[0] * (1 - a) + fg[0] * a),
    Math.round(bg[1] * (1 - a) + fg[1] * a),
    Math.round(bg[2] * (1 - a) + fg[2] * a),
    255,
  ];
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function roundedRectSdf(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}

function renderIcon(size) {
  const bg = [24, 24, 27]; // #18181B obsidian
  const accent = [200, 75, 49]; // #C84B31 warm terracotta
  const ivory = [247, 246, 242]; // #F7F6F2 warm alabaster

  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);

  const cx = size / 2;
  const cy = size / 2;
  const half = size * 0.48;
  const cornerR = size * 0.22;
  const outerRingR = size * 0.29;
  const ringThickness = Math.max(1.1, size * 0.068);
  const innerDotR = size * 0.1;

  for (let y = 0; y < size; y++) {
    const rowStart = y * stride;
    raw[rowStart] = 0; // filter type None
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const idx = rowStart + 1 + x * 4;

      const boxD = roundedRectSdf(px, py, cx, cy, half, half, cornerR);
      const boxAlpha = clamp(0.5 - boxD, 0, 1);

      if (boxAlpha <= 0) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }

      const dist = Math.hypot(px - cx, py - cy);
      let color = [bg[0], bg[1], bg[2], 255];

      // Subtle ivory aperture ring
      const ringD = Math.abs(dist - outerRingR) - ringThickness / 2;
      const ringA = clamp(0.5 - ringD, 0, 1);
      if (ringA > 0) {
        color = blend(color, ivory, ringA);
      }

      // Corner reticle ticks (4 cardinal scan notches)
      const tickWidth = Math.max(1, size * 0.06);
      const tickOuter = size * 0.37;
      const tickInner = size * 0.23;
      const onVert = Math.abs(px - cx) < tickWidth / 2 && Math.abs(py - cy) > tickInner && Math.abs(py - cy) < tickOuter;
      const onHoriz = Math.abs(py - cy) < tickWidth / 2 && Math.abs(px - cx) > tickInner && Math.abs(px - cx) < tickOuter;
      if (onVert || onHoriz) {
        color = blend(color, accent, 0.95);
      }

      // Warm terracotta lens core
      const dotD = dist - innerDotR;
      const dotA = clamp(0.5 - dotD, 0, 1);
      if (dotA > 0) {
        color = blend(color, accent, dotA);
      }

      raw[idx] = color[0];
      raw[idx + 1] = color[1];
      raw[idx + 2] = color[2];
      raw[idx + 3] = Math.round(boxAlpha * 255);
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const size of [16, 32, 48, 128]) {
  const png = renderIcon(size);
  writeFileSync(join(iconsDir, `icon${size}.png`), png);
  console.log(`Generated icon${size}.png (${png.length} bytes)`);
}
