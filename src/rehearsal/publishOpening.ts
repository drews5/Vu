import { zlibSync } from 'fflate';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { readMemberSession } from '../memberHub/session';
import { loadMemberDatabase } from '../utils/loadMemberDatabase';

GlobalWorkerOptions.workerSrc = workerUrl;

// Canvas encodes RGBA, even for black-and-white scores. Pack the first page
// as a one-bit, non-interlaced PNG to keep the initial reader response small.
function chunk(type: string, payload: Uint8Array = new Uint8Array(0)) {
  const bytes = new Uint8Array(payload.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, payload.length);
  bytes.set(new TextEncoder().encode(type), 4);
  bytes.set(payload, 8);
  let crc = 0xffffffff;
  for (const byte of bytes.subarray(4, -4)) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  view.setUint32(bytes.length - 4, ~crc);
  return bytes;
}

function monoPNG({ width, height, data }: ImageData) {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header[8] = 1;
  const stride = 1 + Math.ceil(width / 8);
  const rows = new Uint8Array(height * stride);
  let ink = 0;
  for (let y = 0, p = 0; y < height; y++) {
    const row = y * stride + 1; // PNG filter byte is zero
    for (let x = 0; x < width; x++, p += 4) {
      if (data[p] + 2 * data[p + 1] + data[p + 2] > 4 * 182) {
        rows[row + (x >>> 3)] |= 128 >>> (x & 7);
      } else ink++;
    }
  }
  if (ink < 80 || ink > width * height * 0.65) return;
  return new Blob([new Uint8Array([137,80,78,71,13,10,26,10]), chunk('IHDR', header),
    chunk('IDAT', zlibSync(rows, { level: 8 })), chunk('IEND')], { type: 'image/png' });
}

// This module is loaded only by the officer who has just published a score.
// Both the first page and the interactive reader use exactly the same PDF.
export async function openingPNG(pdf: Blob) {
  const task = getDocument({ data: await pdf.arrayBuffer(), isEvalSupported: false });
  const canvas = document.createElement('canvas');
  try {
    const page = await (await task.promise).getPage(1);
    const base = page.getViewport({ scale: 1 });
    for (const width of [860, 640, 448]) {
      const viewport = page.getViewport({ scale: Math.min(width / base.width, 2048 / base.height) });
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      if (canvas.width < 200 || canvas.height < 100) return;
      const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      if (!context) return;
      await page.render({ canvasContext: context, viewport, background: 'white' }).promise;
      const png = monoPNG(context.getImageData(0, 0, canvas.width, canvas.height));
      if (png && png.size <= 40000) return png;
    }
  } finally {
    canvas.width = canvas.height = 0;
    await task.destroy();
  }
}

export async function publishOpening(token: string, key: string, layout: 0 | 1 | 2, pdf: Blob) {
  if (!token || token !== readMemberSession()) return;
  const png = await openingPNG(pdf);
  if (!png || token !== readMemberSession()) return;
  const bytes = new Uint8Array(await png.arrayBuffer());
  const image = btoa(String.fromCharCode(...bytes));
  const client = await loadMemberDatabase();
  if (token !== readMemberSession()) return;
  const result = await client.rpc('vu_hub_publish_opening', {
    p_token: token, p_source: key, p_layout: layout, p_image: image,
  });
  if (!result.error && result.data === 'ready' && token === readMemberSession()) {
    const { rememberOpening } = await import('./scoreCache');
    rememberOpening(token, key, layout, image);
  }
}
