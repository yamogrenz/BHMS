const MB = 1024 * 1024;
export const MAX_PHOTO_SOURCE_BYTES = 100 * MB;
const TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PIXELS = 40_000_000;
const MAX_DIMENSION = 2000;
let pending: Promise<unknown> = Promise.resolve();

export function photoSelectionError(file: File): string {
  if (!file.size || !TYPES.includes(file.type)) return 'Choose a valid JPG, PNG or WebP photo.';
  if (file.size > MAX_PHOTO_SOURCE_BYTES) return `This photo is too large to process. Choose a photo up to ${MAX_PHOTO_SOURCE_BYTES / MB} MB.`;
  return '';
}

function encode(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not prepare this photo. Choose another image.')), 'image/webp', quality));
}

async function optimize(file: File, maxBytes: number): Promise<File> {
  // Inspect dimensions before decoding to avoid allocating an enormous bitmap.
  const header = new Uint8Array(await file.slice(0, 512 * 1024).arrayBuffer());
  const view = new DataView(header.buffer);
  let dimensions: [number, number] | undefined;
  if (file.type === 'image/png' && header.length >= 24 && view.getUint32(0) === 0x89504e47) dimensions = [view.getUint32(16), view.getUint32(20)];
  if (file.type === 'image/jpeg' && header[0] === 255 && header[1] === 216) {
    let position = 2;
    while (position + 4 <= header.length) {
      if (header[position++] !== 255) break;
      while (header[position] === 255) position++;
      const marker = header[position++];
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x01 || marker >= 0xd0 && marker <= 0xd7) continue;
      if (position + 2 > header.length) break;
      const length = view.getUint16(position);
      if (length < 2 || position + length > header.length) break;
      if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker) && length >= 7) {
        dimensions = [view.getUint16(position + 5), view.getUint16(position + 3)]; break;
      }
      position += length;
    }
  }
  if (file.type === 'image/webp' && header.length >= 30 && String.fromCharCode(...header.slice(0, 4)) === 'RIFF' && String.fromCharCode(...header.slice(8, 12)) === 'WEBP') {
    const kind = String.fromCharCode(...header.slice(12, 16));
    if (kind === 'VP8X') dimensions = [1 + header[24] + (header[25] << 8) + (header[26] << 16), 1 + header[27] + (header[28] << 8) + (header[29] << 16)];
    if (kind === 'VP8L' && header[20] === 0x2f) dimensions = [1 + header[21] + ((header[22] & 0x3f) << 8), 1 + (header[22] >> 6) + (header[23] << 2) + ((header[24] & 0x0f) << 10)];
    if (kind === 'VP8 ') dimensions = [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
  }
  if (!dimensions || !dimensions[0] || !dimensions[1]) throw new Error('This photo could not be read. Choose a valid JPG, PNG or WebP photo.');
  if (dimensions[0] * dimensions[1] > MAX_PIXELS) throw new Error('Photo resolution is too large. Choose a photo up to 40 megapixels.');
  const url = URL.createObjectURL(file);
  const image = new Image();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const canvas = document.createElement('canvas');
  try {
    await new Promise<void>((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('This photo took too long to process. Choose a smaller copy.')), 20_000);
      image.onload = () => { clearTimeout(timer); resolve(); };
      image.onerror = () => reject(new Error('This photo could not be read. Choose a valid JPG, PNG or WebP photo.'));
      image.src = url;
    });
    const width = image.naturalWidth, height = image.naturalHeight;
    if (!width || !height || width * height > MAX_PIXELS) throw new Error('Photo resolution is too large. Choose a photo up to 40 megapixels.');
    const scale = Math.min(1, MAX_DIMENSION / Math.max(width, height));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Photo processing is unavailable in this browser. Try a smaller photo.');
    // Retry encoding at lower quality, then smaller dimensions, within a fixed bound.
    for (const size of [1, 0.8, 0.64]) {
      canvas.width = Math.max(1, Math.round(width * scale * size));
      canvas.height = Math.max(1, Math.round(height * scale * size));
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.72, 0.6]) {
        const blob = await encode(canvas, quality);
        if (blob.size && blob.size <= maxBytes && TYPES.includes(blob.type)) {
          const extension = blob.type === 'image/webp' ? 'webp' : blob.type === 'image/png' ? 'png' : 'jpg';
          return new File([blob], file.name.replace(/\.[^.]+$/, '') + '.' + extension, { type: blob.type, lastModified: file.lastModified });
        }
      }
    }
    throw new Error('This photo could not be reduced enough to upload. Choose a smaller copy.');
  } finally {
    clearTimeout(timer);
    image.onload = image.onerror = null;
    image.src = '';
    URL.revokeObjectURL(url);
    canvas.width = canvas.height = 0;
  }
}

export function preparePhoto(file: File, maxBytes = 5 * MB): Promise<File> {
  const error = photoSelectionError(file);
  if (error) return Promise.reject(new Error(error));
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) return Promise.reject(new Error('Invalid photo upload limit.'));
  // Compact files retain their original bytes; the server still validates and normalizes them.
  if (file.size <= Math.min(MB, maxBytes)) return Promise.resolve(file);
  // Only one large photo is decoded at once, including across different pickers.
  const task = pending.then(() => optimize(file, maxBytes));
  pending = task.then(() => undefined, () => undefined);
  return task;
}

function readDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Could not read this photo.'));
    reader.onerror = reader.onabort = () => reject(new Error('Could not read this photo. Please try again.'));
    reader.readAsDataURL(file);
  });
}

export function photoDataUrl(file: File, maxBytes = 5 * MB): Promise<string> {
  const error = photoSelectionError(file);
  if (error) return Promise.reject(new Error(error));
  // Keep the FileReader lifecycle synchronous for already compact photos.
  return file.size <= Math.min(MB, maxBytes) ? readDataUrl(file) : preparePhoto(file, maxBytes).then(readDataUrl);
}

export function photoPreparationError(error: unknown): string {
  return error instanceof Error ? error.message : 'Could not prepare this photo. Please try again.';
}
