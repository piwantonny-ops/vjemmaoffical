import type { DatabaseState, StoredUploadJob, WorkerEnv } from './types';

export const CHUNK_SIZE_5_MIB = 5 * 1024 * 1024; // Exact 5 MiB (R2 minimum multipart size)
export const ABANDONED_UPLOAD_MS = 48 * 60 * 60 * 1000; // 48 hours

export function isSafeR2Key(key: string): boolean {
  const k = String(key || '').trim();
  if (!k || k.length > 512) return false;
  if (k.startsWith('/') || k.includes('\\') || k.includes('\0')) return false;
  if (k.split('/').some((seg) => seg === '..')) return false;
  return true;
}

export function sanitizeUploadFilename(filename: string): string {
  return (
    filename
      .replace(/[/\\]/g, '_')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 140) || 'movie.mp4'
  );
}

export function guessVideoContentType(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.mkv')) return 'video/x-matroska';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.m3u8')) return 'application/vnd.apple.mpegurl';
  if (lower.endsWith('.ts') || lower.endsWith('.m2ts')) return 'video/mp2t';
  if (lower.endsWith('.flv')) return 'video/x-flv';
  if (lower.endsWith('.avi')) return 'video/x-msvideo';
  if (lower.endsWith('.ogg') || lower.endsWith('.ogv')) return 'video/ogg';
  return 'application/octet-stream';
}

export function extractR2KeyFromUrl(urlOrKey: string, publicBaseUrl?: string): string {
  const raw = String(urlOrKey || '').trim();
  if (!raw) return '';
  if (!/^https?:\/\//i.test(raw)) return raw;
  try {
    const u = new URL(raw);
    if (publicBaseUrl) {
      const pub = new URL(publicBaseUrl);
      if (u.hostname === pub.hostname) {
        return decodeURIComponent(u.pathname.replace(/^\//, ''));
      }
    }
    if (u.hostname.endsWith('.r2.dev') || u.hostname.endsWith('.workers.dev')) {
      return decodeURIComponent(u.pathname.replace(/^\//, ''));
    }
  } catch {
    // Return raw
  }
  return raw;
}

export async function testR2Binding(bucket: R2Bucket | undefined, bucketName: string) {
  if (!bucket) {
    return {
      ok: false,
      message: 'Cloudflare R2 binding (MOVIES_BUCKET) is not attached to this Worker yet.',
    };
  }
  try {
    // Read-only probe: never writes, modifies, or deletes existing movie files.
    const listed = await bucket.list({ limit: 1 });
    return {
      ok: true,
      message: `Connected read-only to R2 bucket "${bucketName}" (${listed.objects.length > 0 ? 'existing media verified' : 'bucket ready'}).`,
      bucketName,
      objectSampleCount: listed.objects.length,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Could not list R2 bucket.',
    };
  }
}

export async function startDirectR2Multipart(
  bucket: R2Bucket,
  r2Key: string,
  filename: string
): Promise<string> {
  if (!isSafeR2Key(r2Key)) {
    throw new Error('Invalid R2 destination key.');
  }
  const mp = await bucket.createMultipartUpload(r2Key, {
    httpMetadata: {
      contentType: guessVideoContentType(filename),
    },
    customMetadata: {
      originalFilename: filename.slice(0, 180),
      uploadedBy: 'vjemma-worker',
    },
  });
  return mp.uploadId;
}

export async function uploadDirectR2Part(
  bucket: R2Bucket,
  job: StoredUploadJob,
  partNumber: number,
  body: ReadableStream<Uint8Array> | ArrayBuffer | Uint8Array
): Promise<{ partNumber: number; etag: string }> {
  if (!isSafeR2Key(job.r2Key)) {
    throw new Error('Invalid R2 destination key.');
  }
  const mp = bucket.resumeMultipartUpload(job.r2Key, job.r2UploadId);
  const uploaded = await mp.uploadPart(partNumber, body);
  return { partNumber: uploaded.partNumber, etag: uploaded.etag };
}

export async function completeDirectR2Multipart(
  bucket: R2Bucket,
  job: StoredUploadJob
): Promise<{ key: string; size?: number }> {
  if (!isSafeR2Key(job.r2Key)) {
    throw new Error('Invalid R2 destination key.');
  }
  const orderedParts = Object.entries(job.parts)
    .filter(([, p]) => p.status === 'completed' && Boolean(p.etag))
    .map(([num, p]) => ({ partNumber: Number(num), etag: p.etag }))
    .sort((a, b) => a.partNumber - b.partNumber);

  if (orderedParts.length === 0) {
    throw new Error('No completed parts found to assemble.');
  }

  const mp = bucket.resumeMultipartUpload(job.r2Key, job.r2UploadId);
  const obj = await mp.complete(orderedParts);
  return { key: obj.key, size: obj.size };
}

export async function abortDirectR2Multipart(bucket: R2Bucket, job: StoredUploadJob): Promise<void> {
  if (!isSafeR2Key(job.r2Key)) return;
  try {
    const mp = bucket.resumeMultipartUpload(job.r2Key, job.r2UploadId);
    await mp.abort();
  } catch {
    // Ignore if already completed or expired in R2
  }
}

export async function streamR2ObjectWithRange(
  request: Request,
  bucket: R2Bucket,
  key: string,
  options: { action: 'stream' | 'download'; fileName?: string }
): Promise<Response> {
  if (!isSafeR2Key(key)) {
    return new Response(JSON.stringify({ error: 'Invalid media key.' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const rangeHeader = request.headers.get('Range');
  let object: R2ObjectBody | null = null;
  let start = 0;
  let end: number | undefined;
  let totalSize = 0;

  if (rangeHeader && rangeHeader.startsWith('bytes=')) {
    const head = await bucket.head(key);
    if (!head) {
      return new Response(JSON.stringify({ error: 'Media object not found in storage.' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    totalSize = head.size;
    const match = rangeHeader.match(/bytes=(\d*)-(\d*)/);
    if (match) {
      start = match[1] ? parseInt(match[1], 10) : 0;
      end = match[2] ? parseInt(match[2], 10) : totalSize - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= totalSize) {
        return new Response(null, {
          status: 416,
          headers: { 'Content-Range': `bytes */${totalSize}` },
        });
      }
      end = Math.min(end, totalSize - 1);
      object = await bucket.get(key, {
        range: { offset: start, length: end - start + 1 },
      });
    }
  } else {
    object = await bucket.get(key);
    if (object) {
      totalSize = object.size;
      end = Math.max(0, totalSize - 1);
    }
  }

  if (!object) {
    return new Response(JSON.stringify({ error: 'Media object not found in storage.' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const headers = new Headers();
  object.writeHttpMetadata(headers);
  if (!headers.get('Content-Type')) {
    headers.set('Content-Type', guessVideoContentType(key));
  }
  headers.set('Accept-Ranges', 'bytes');
  headers.set('Cache-Control', 'private, max-age=300');
  headers.set('X-Content-Type-Options', 'nosniff');

  if (options.action === 'download') {
    const safeDl = (options.fileName || key.split('/').pop() || 'vjemma-movie.mp4').replace(/["\r\n]/g, '_');
    headers.set('Content-Disposition', `attachment; filename="${safeDl}"`);
  }

  if (rangeHeader && end !== undefined && totalSize > 0) {
    headers.set('Content-Range', `bytes ${start}-${end}/${totalSize}`);
    headers.set('Content-Length', String(end - start + 1));
    return new Response(object.body, { status: 206, headers });
  }

  headers.set('Content-Length', String(object.size));
  return new Response(object.body, { status: 200, headers });
}

export async function cleanupAbandonedUploads(env: WorkerEnv, db: DatabaseState): Promise<number> {
  const cutoff = Date.now() - ABANDONED_UPLOAD_MS;
  let cleaned = 0;

  for (const job of db.uploads) {
    if (job.status !== 'uploading' && job.status !== 'paused' && job.status !== 'pending') continue;
    const updatedMs = new Date(job.updatedAt || job.createdAt).getTime();
    if (!Number.isFinite(updatedMs) || updatedMs > cutoff) continue;

    // Only abort multipart uploads strictly under our new upload prefix; never delete existing media files.
    const prefix = (db.settings.r2UploadPrefix || env.R2_NEW_UPLOAD_PREFIX || 'vjemma/uploads').replace(/\/$/, '');
    if (env.MOVIES_BUCKET && job.r2Key.startsWith(`${prefix}/`) && job.r2UploadId && !job.r2UploadId.startsWith('mp_')) {
      await abortDirectR2Multipart(env.MOVIES_BUCKET, job);
    }

    job.status = 'aborted';
    job.updatedAt = new Date().toISOString();
    cleaned += 1;
  }

  return cleaned;
}
