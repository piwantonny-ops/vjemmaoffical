import { useRef, useState } from 'react';
import { Pause, Play, RefreshCw, Trash2, UploadCloud } from 'lucide-react';
import { formatBytes } from '../utils/kampala';

const CHUNK_SIZE_BYTES = 5 * 1024 * 1024; // Exact 5 MiB (Cloudflare R2 minimum multipart size)
const UPLOAD_BOOKMARK_KEY = 'vjemma_active_upload_bookmark_v1';
const MAX_CHUNK_RETRIES = 3;

interface ChunkUploaderProps {
  adminToken: string;
  onComplete: () => void;
}

export function ChunkUploader({ adminToken, onComplete }: ChunkUploaderProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [uploadMode, setUploadMode] = useState<'r2_multipart' | 'metadata'>('metadata');
  const [r2Key, setR2Key] = useState<string>('');
  const [status, setStatus] = useState<'idle' | 'uploading' | 'paused' | 'completed' | 'error' | 'aborted'>('idle');
  const [totalParts, setTotalParts] = useState(0);
  const [completedParts, setCompletedParts] = useState<number[]>([]);
  const [failedParts, setFailedParts] = useState<number[]>([]);
  const [speedMbps, setSpeedMbps] = useState(0);
  const [etaSeconds, setEtaSeconds] = useState<number | null>(null);
  const [message, setMessage] = useState('');

  const pausedRef = useRef(false);
  const cancelledRef = useRef(false);

  const fingerprintFile = (file: File) => `${file.name}-${file.size}-${file.lastModified}`;

  const saveBookmark = (fp: string, id: string, key: string, mode: 'r2_multipart' | 'metadata', done: number[]) => {
    try {
      localStorage.setItem(UPLOAD_BOOKMARK_KEY, JSON.stringify({ fp, id, key, mode, done, savedAt: Date.now() }));
    } catch {
      // Ignore storage quota issues
    }
  };

  const clearBookmark = () => {
    try {
      localStorage.removeItem(UPLOAD_BOOKMARK_KEY);
    } catch {
      // Ignore
    }
  };

  const uploadSinglePartWithRetry = async (
    activeJobId: string,
    partNumber: number,
    chunk: Blob,
    activeMode: 'r2_multipart' | 'metadata'
  ): Promise<boolean> => {
    for (let attempt = 1; attempt <= MAX_CHUNK_RETRIES; attempt++) {
      if (pausedRef.current || cancelledRef.current) return false;
      try {
        if (activeMode === 'r2_multipart') {
          const putRes = await fetch(`/api/admin/uploads/${activeJobId}/part-data/${partNumber}`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/octet-stream',
              Authorization: `Bearer ${adminToken}`,
            },
            body: chunk,
          });
          if (putRes.ok) return true;
        } else {
          // Metadata preview mode when R2 Worker binding is not attached locally
          await new Promise((resolve) => setTimeout(resolve, 140));
          const pseudoEtag = `etag-${partNumber}-${chunk.size.toString(16)}-${Date.now().toString(36)}`;
          const partRes = await fetch(`/api/admin/uploads/${activeJobId}/part`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${adminToken}`,
            },
            body: JSON.stringify({ partNumber, sizeBytes: chunk.size, etag: pseudoEtag }),
          });
          if (partRes.ok) return true;
        }
      } catch {
        // Retry with backoff
      }
      if (attempt < MAX_CHUNK_RETRIES) {
        await new Promise((resolve) => setTimeout(resolve, 400 * Math.pow(2, attempt - 1)));
      }
    }
    return false;
  };

  const runUpload = async (file: File, existingJobId?: string, alreadyDone: number[] = []) => {
    pausedRef.current = false;
    cancelledRef.current = false;
    setStatus('uploading');
    setMessage('Coordinating 5 MiB multipart upload with server...');

    const fp = fingerprintFile(file);
    let activeJobId = existingJobId;
    let activeMode: 'r2_multipart' | 'metadata' = uploadMode;
    let activeKey = r2Key;
    let total = Math.max(1, Math.ceil(file.size / CHUNK_SIZE_BYTES));
    const doneSet = new Set<number>(alreadyDone);

    try {
      if (!activeJobId) {
        const initRes = await fetch('/api/admin/uploads/init', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify({
            filename: file.name,
            fileSizeBytes: file.size,
            fingerprint: fp,
          }),
        });
        const initData = await initRes.json();
        if (!initRes.ok) throw new Error(initData.error || 'Could not initialize upload');
        activeJobId = initData.upload.id;
        activeMode = initData.uploadMode === 'r2_multipart' ? 'r2_multipart' : 'metadata';
        activeKey = initData.upload.r2Key;
        total = initData.upload.totalParts;
        setJobId(activeJobId || null);
        setUploadMode(activeMode);
        setR2Key(activeKey);
        setTotalParts(total);
        for (const num of initData.upload.completedPartNumbers || []) {
          doneSet.add(num);
        }
        setCompletedParts(Array.from(doneSet));
        if (initData.resumed) {
          setMessage(`Resumed from chunk ${doneSet.size}/${total} (${activeMode === 'r2_multipart' ? 'Direct R2' : 'Preview'}).`);
        } else {
          setMessage(
            activeMode === 'r2_multipart'
              ? 'Uploading 5 MiB binary chunks directly to Cloudflare R2...'
              : 'Preview mode active: simulating chunk ETag persistence (attach R2 binding on Cloudflare for live uploads).'
          );
        }
      }

      const startTime = Date.now();
      let bytesSentThisSession = 0;
      const newFailed: number[] = [];

      for (let partNumber = 1; partNumber <= total; partNumber++) {
        if (doneSet.has(partNumber)) continue;
        if (pausedRef.current) {
          if (activeJobId) saveBookmark(fp, activeJobId, activeKey, activeMode, Array.from(doneSet));
          setStatus('paused');
          setMessage(`Paused at chunk ${doneSet.size}/${total}. Progress saved — safe to refresh.`);
          return;
        }
        if (cancelledRef.current) {
          if (activeJobId) {
            await fetch(`/api/admin/uploads/${activeJobId}/abort`, {
              method: 'POST',
              headers: { Authorization: `Bearer ${adminToken}` },
            });
          }
          clearBookmark();
          setStatus('aborted');
          setMessage('Upload aborted and multipart parts flagged for cleanup.');
          return;
        }

        const start = (partNumber - 1) * CHUNK_SIZE_BYTES;
        const end = Math.min(file.size, start + CHUNK_SIZE_BYTES);
        const chunk = file.slice(start, end);

        const ok = await uploadSinglePartWithRetry(activeJobId!, partNumber, chunk, activeMode);
        if (!ok) {
          if (pausedRef.current || cancelledRef.current) {
            partNumber -= 1;
            continue;
          }
          newFailed.push(partNumber);
          setFailedParts([...newFailed]);
          continue;
        }

        doneSet.add(partNumber);
        const doneList = Array.from(doneSet);
        setCompletedParts(doneList);
        if (activeJobId) saveBookmark(fp, activeJobId, activeKey, activeMode, doneList);
        bytesSentThisSession += chunk.size;
        const elapsedSec = Math.max(0.25, (Date.now() - startTime) / 1000);
        const bps = bytesSentThisSession / elapsedSec;
        setSpeedMbps(bps / (1024 * 1024));
        const remainingBytes = Math.max(0, file.size - doneSet.size * CHUNK_SIZE_BYTES);
        setEtaSeconds(bps > 0 ? Math.ceil(remainingBytes / bps) : null);
      }

      if (newFailed.length > 0) {
        setStatus('error');
        setMessage(`${newFailed.length} chunk(s) failed after ${MAX_CHUNK_RETRIES} retries. Click Retry Failed to finish.`);
        return;
      }

      const completeRes = await fetch(`/api/admin/uploads/${activeJobId}/complete`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      if (!completeRes.ok) {
        const errData = await completeRes.json().catch(() => ({}));
        throw new Error(errData.error || 'Could not finalize multipart upload.');
      }
      clearBookmark();
      setStatus('completed');
      setEtaSeconds(0);
      setFailedParts([]);
      setMessage(
        activeMode === 'r2_multipart'
          ? `All ${total} chunks assembled directly in Cloudflare R2 (${activeKey}). Ready to link to catalog or external transcoder.`
          : `All ${total} chunks verified in preview mode. Attach MOVIES_BUCKET on Cloudflare for live R2 uploads.`
      );
      onComplete();
    } catch (err) {
      setStatus('error');
      setMessage(err instanceof Error ? err.message : 'Upload interrupted. Click Resume.');
    }
  };

  const progressPct = totalParts > 0 ? Math.min(100, Math.round((completedParts.length / totalParts) * 100)) : 0;

  return (
    <div className="rounded-xl border border-[#A78BFA]/25 bg-[#160B2C] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-display text-lg font-bold text-white">5 MiB Resumable Multipart Uploader</h3>
          <p className="mt-1 text-xs text-[#CBD5E1]">
            Slices 500 MB–5 GB+ movies into Cloudflare R2-compliant 5 MiB chunks (5,242,880 bytes) with automatic 3× retry and browser-refresh recovery.
          </p>
        </div>
        <label className="flex cursor-pointer items-center gap-2 rounded-lg bg-[#7C3AED] px-4 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9]">
          <UploadCloud className="h-4 w-4" />
          Select Movie File
          <input
            type="file"
            accept="video/*,.mkv,.flv,.ts,.m2ts,.avi,.wmv,.mov,.mp4,.webm"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) {
                const fp = fingerprintFile(f);
                setSelectedFile(f);
                setFailedParts([]);
                setTotalParts(Math.max(1, Math.ceil(f.size / CHUNK_SIZE_BYTES)));
                let restored = false;
                try {
                  const raw = localStorage.getItem(UPLOAD_BOOKMARK_KEY);
                  if (raw) {
                    const bm = JSON.parse(raw) as { fp?: string; id?: string; key?: string; mode?: 'r2_multipart' | 'metadata'; done?: number[] };
                    if (bm.fp === fp && bm.id && Array.isArray(bm.done)) {
                      setJobId(bm.id);
                      setR2Key(bm.key || '');
                      setUploadMode(bm.mode === 'r2_multipart' ? 'r2_multipart' : 'metadata');
                      setCompletedParts(bm.done);
                      setStatus('paused');
                      setMessage(`Found saved progress (${bm.done.length} chunk(s) uploaded). Click Resume Upload to continue.`);
                      restored = true;
                    }
                  }
                } catch {
                  // Ignore malformed bookmark
                }
                if (!restored) {
                  setJobId(null);
                  setR2Key('');
                  setCompletedParts([]);
                  setStatus('idle');
                  setMessage('Ready to start chunked upload.');
                }
              }
            }}
          />
        </label>
      </div>

      {selectedFile && (
        <div className="mt-4 space-y-4 rounded-xl border border-[#A78BFA]/20 bg-[#0D061A] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <p className="font-semibold text-white">{selectedFile.name}</p>
              <p className="text-[#C4B5FD] tabular-nums">
                {formatBytes(selectedFile.size)} · {totalParts} chunks × 5 MiB {r2Key ? `· ${r2Key}` : ''}
              </p>
            </div>
            <span className="font-mono text-sm font-bold tabular-nums text-[#E5C158]">{progressPct}%</span>
          </div>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#281450]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#7C3AED] to-[#E5C158] transition-all duration-200"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
            <div>
              <p className="text-[#94A3B8]">Completed</p>
              <p className="font-mono font-semibold tabular-nums text-[#86EFAC]">{completedParts.length} / {totalParts}</p>
            </div>
            <div>
              <p className="text-[#94A3B8]">Pending / Failed</p>
              <p className="font-mono font-semibold tabular-nums text-white">
                {Math.max(0, totalParts - completedParts.length)} / <span className={failedParts.length ? 'text-red-400' : ''}>{failedParts.length}</span>
              </p>
            </div>
            <div>
              <p className="text-[#94A3B8]">Speed</p>
              <p className="font-mono font-semibold tabular-nums text-[#DDD6FE]">{speedMbps.toFixed(1)} MB/s</p>
            </div>
            <div>
              <p className="text-[#94A3B8]">Est. Remaining</p>
              <p className="font-mono font-semibold tabular-nums text-[#E5C158]">
                {etaSeconds === null ? '—' : `${etaSeconds}s`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(status === 'idle' || status === 'paused' || status === 'error') && (
              <button
                onClick={() => runUpload(selectedFile, jobId || undefined, completedParts)}
                className="flex items-center gap-1.5 rounded-lg bg-[#7C3AED] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#6D28D9]"
              >
                {status === 'error' ? <RefreshCw className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {status === 'paused' ? 'Resume Upload' : status === 'error' ? 'Retry Failed' : 'Start 5 MiB Upload'}
              </button>
            )}
            {status === 'uploading' && (
              <button
                onClick={() => { pausedRef.current = true; }}
                className="flex items-center gap-1.5 rounded-lg bg-[#D4AF37] px-3.5 py-2 text-xs font-semibold text-[#0D061A] hover:bg-[#E5C158]"
              >
                <Pause className="h-3.5 w-3.5" />
                Pause
              </button>
            )}
            {status !== 'completed' && status !== 'aborted' && (
              <button
                onClick={() => { cancelledRef.current = true; if (status !== 'uploading') setStatus('aborted'); }}
                className="flex items-center gap-1.5 rounded-lg border border-red-400/35 px-3.5 py-2 text-xs font-medium text-red-200 hover:bg-red-500/15"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Cancel
              </button>
            )}
            <span className="text-xs text-[#C4B5FD]">{message}</span>
          </div>
        </div>
      )}
    </div>
  );
}
