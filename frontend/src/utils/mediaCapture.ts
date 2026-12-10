export interface CompressedPhotoResult {
  dataBase64: string;
  mime: 'image/jpeg';
  sizeBytes: number;
  previewUrl: string;
}

export interface RecordedVoiceResult {
  dataBase64: string;
  mime: string;
  durationSeconds: number;
  sizeBytes: number;
  previewUrl: string;
}

const MAX_PHOTO_DIMENSION = 1280;
const MAX_PHOTO_BYTES = 300 * 1024;
export const MAX_VOICE_SECONDS = 60;

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read media blob'));
    reader.readAsDataURL(blob);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Unable to decode selected image'));
    img.src = src;
  });
}

function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Canvas JPEG encoding failed'));
      },
      'image/jpeg',
      quality
    );
  });
}

export async function compressPhotoToJpeg(file: File): Promise<CompressedPhotoResult> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;

    if (width > MAX_PHOTO_DIMENSION || height > MAX_PHOTO_DIMENSION) {
      const scale = MAX_PHOTO_DIMENSION / Math.max(width, height);
      width = Math.max(1, Math.round(width * scale));
      height = Math.max(1, Math.round(height * scale));
    }

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable');
    }

    let bestBlob: Blob | null = null;
    for (let pass = 0; pass < 3; pass++) {
      canvas.width = width;
      canvas.height = height;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      for (const q of [0.82, 0.7, 0.58, 0.46, 0.35]) {
        const blob = await canvasToJpegBlob(canvas, q);
        bestBlob = blob;
        if (blob.size <= MAX_PHOTO_BYTES) {
          const dataBase64 = await blobToBase64(blob);
          const previewUrl = URL.createObjectURL(blob);
          return {
            dataBase64,
            mime: 'image/jpeg',
            sizeBytes: blob.size,
            previewUrl,
          };
        }
      }

      // If still over 300 KB at lowest quality, shrink dimensions by 75% and retry
      width = Math.max(320, Math.round(width * 0.75));
      height = Math.max(320, Math.round(height * 0.75));
    }

    if (!bestBlob || bestBlob.size > MAX_PHOTO_BYTES) {
      throw new Error('Photo could not be compressed under 300 KB');
    }

    const dataBase64 = await blobToBase64(bestBlob);
    const previewUrl = URL.createObjectURL(bestBlob);
    return {
      dataBase64,
      mime: 'image/jpeg',
      sizeBytes: bestBlob.size,
      previewUrl,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function pickVoiceMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  if (MediaRecorder.isTypeSupported('audio/webm')) return 'audio/webm';
  if (MediaRecorder.isTypeSupported('audio/mp4')) return 'audio/mp4';
  if (MediaRecorder.isTypeSupported('audio/ogg')) return 'audio/ogg';
  return '';
}

export function normalizeVoiceMime(rawMime: string): 'audio/webm' | 'audio/mp4' | 'audio/ogg' {
  const lower = rawMime.toLowerCase();
  if (lower.includes('mp4')) return 'audio/mp4';
  if (lower.includes('ogg')) return 'audio/ogg';
  return 'audio/webm';
}
