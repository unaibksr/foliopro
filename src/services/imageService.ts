import {
  getPendingMedia,
  savePendingMedia,
} from '../db/indexedDb';
import type { PendingMedia } from '../types/note';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';

export const FOLIO_MEDIA_PREFIX = 'folio-media://';
export const MAX_IMAGE_DIMENSION = 1600;
export const WEBP_QUALITY = 0.82;

const objectUrlCache = new Map<string, string>();

/**
 * Resizes an image file to at most 1600px on its longest edge and compresses
 * it to WebP (quality 0.82) via an offscreen <canvas>.
 */
export async function compressImageToWebp(file: File | Blob): Promise<Blob> {
  if (typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
    return file;
  }

  try {
    const bitmap = await createImageBitmap(file);
    let { width, height } = bitmap;
    const longest = Math.max(width, height);
    if (longest > MAX_IMAGE_DIMENSION) {
      const scale = MAX_IMAGE_DIMENSION / longest;
      width = Math.round(width * scale);
      height = Math.round(height * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();

    const compressed = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/webp', WEBP_QUALITY);
    });
    return compressed ?? file;
  } catch {
    return file;
  }
}

export async function uploadPendingMediaBlob(
  record: PendingMedia,
): Promise<string | null> {
  if (!isSupabaseConfigured()) return null;
  const supabase = await getSupabaseClient();
  if (!supabase) return null;

  const { data: userData } = await supabase.auth.getUser();
  const userId = userData.user?.id;
  if (!userId) return null;

  const ext = record.mimeType === 'image/png'
    ? 'png'
    : record.mimeType === 'image/jpeg'
      ? 'jpg'
      : record.mimeType === 'image/gif'
        ? 'gif'
        : 'webp';

  const storagePath = `${userId}/${record.noteId}/${record.id}.${ext}`;
  const { error } = await supabase.storage
    .from('note-images')
    .upload(storagePath, record.blob, {
      contentType: record.mimeType,
      upsert: true,
    });

  if (error) {
    throw error;
  }

  const { data } = supabase.storage
    .from('note-images')
    .getPublicUrl(storagePath);

  return data.publicUrl;
}

/**
 * Processes an image selected/pasted/dropped by the user:
 * 1. Compresses to <= 1600px WebP.
 * 2. If online & authenticated with Supabase, uploads immediately to `note-images`.
 * 3. Otherwise saves as a binary Blob in IndexedDB `pendingMedia` and returns
 *    a `folio-media://<id>` placeholder (never a bloated base64 data URL).
 */
export async function processAndStoreImage(
  file: File | Blob,
  noteId: string,
): Promise<string> {
  const compressed = await compressImageToWebp(file);
  const mimeType = compressed.type || 'image/webp';

  const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  if (isOnline && isSupabaseConfigured()) {
    try {
      const tempRecord: PendingMedia = {
        id: `img_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        noteId,
        blob: compressed,
        mimeType,
        createdAt: Date.now(),
      };
      const publicUrl = await uploadPendingMediaBlob(tempRecord);
      if (publicUrl) return publicUrl;
    } catch {
      // Fall through to offline IndexedDB pendingMedia store
    }
  }

  const pending = await savePendingMedia(noteId, compressed, mimeType);
  return `${FOLIO_MEDIA_PREFIX}${pending.id}`;
}

/**
 * Resolves `folio-media://<id>` to a local Object URL for rendering in the editor.
 */
export async function resolveMediaUrl(src: string): Promise<string> {
  if (!src.startsWith(FOLIO_MEDIA_PREFIX)) return src;
  const mediaId = src.slice(FOLIO_MEDIA_PREFIX.length);
  const cached = objectUrlCache.get(mediaId);
  if (cached) return cached;

  const record = await getPendingMedia(mediaId);
  if (!record) return src;
  const url = URL.createObjectURL(record.blob);
  objectUrlCache.set(mediaId, url);
  return url;
}

export function revokeCachedMediaUrl(mediaId: string): void {
  const cached = objectUrlCache.get(mediaId);
  if (cached) {
    URL.revokeObjectURL(cached);
    objectUrlCache.delete(mediaId);
  }
}
