import React, { useEffect, useRef, useState } from 'react';
import { Camera, Mic, Send, Square, Trash2 } from 'lucide-react';
import { ApiError, NetworkOfflineError } from '../../services/apiClient';
import { postEventAttachment } from '../../services/eventsService';
import { enqueueAttachment } from '../../services/offlineOutbox';
import { useFieldI18n } from '../../i18n/useFieldI18n';

interface FieldAttachmentCaptureProps {
  eventId: string;
  verdictClientId?: string | null;
  onAttachmentDone: (queuedOffline: boolean) => void;
}

interface PendingAttachment {
  kind: 'PHOTO' | 'VOICE';
  mime: string;
  dataBase64: string;
  sizeBytes: number;
  durationSeconds: number | null;
  previewUrl: string;
}

export const FieldAttachmentCapture: React.FC<FieldAttachmentCaptureProps> = ({
  eventId,
  verdictClientId = null,
  onAttachmentDone,
}) => {
  const { t } = useFieldI18n();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const startedAtRef = useRef<number>(0);

  const [pending, setPending] = useState<PendingAttachment | null>(null);
  const [recording, setRecording] = useState<boolean>(false);
  const [secondsLeft, setSecondsLeft] = useState<number>(60);
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const pendingClientIdRef = useRef<string | null>(null);

  const clearPending = () => {
    if (pending?.previewUrl) {
      URL.revokeObjectURL(pending.previewUrl);
    }
    setPending(null);
    pendingClientIdRef.current = null;
  };

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((tr) => tr.stop());
      }
    };
  }, []);

  const handlePhotoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const { compressPhotoToJpeg } = await import('../../utils/mediaCapture');
      const compressed = await compressPhotoToJpeg(file);
      clearPending();
      setPending({
        kind: 'PHOTO',
        mime: compressed.mime,
        dataBase64: compressed.dataBase64,
        sizeBytes: compressed.sizeBytes,
        durationSeconds: null,
        previewUrl: compressed.previewUrl,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to compress photo.');
    } finally {
      setBusy(false);
    }
  };

  const stopVoiceRecording = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      recorderRef.current.stop();
    }
    setRecording(false);
  };

  const startVoiceRecording = async () => {
    setError(null);
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setError('Microphone recording is not supported in this browser.');
      return;
    }
    try {
      const {
        MAX_VOICE_SECONDS,
        blobToBase64,
        normalizeVoiceMime,
        pickVoiceMimeType,
      } = await import('../../utils/mediaCapture');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const preferredMime = pickVoiceMimeType();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      startedAtRef.current = Date.now();
      setSecondsLeft(MAX_VOICE_SECONDS);
      setRecording(true);
      recorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        streamRef.current = null;
        const durationSeconds = Math.min(
          MAX_VOICE_SECONDS,
          Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000))
        );
        const rawMime = recorder.mimeType || preferredMime || 'audio/webm';
        const mime = normalizeVoiceMime(rawMime);
        const blob = new Blob(chunksRef.current, { type: mime });
        if (blob.size > 512 * 1024) {
          setError('Voice note exceeds 512 KB limit; please record a shorter note.');
          return;
        }
        try {
          const dataBase64 = await blobToBase64(blob);
          const previewUrl = URL.createObjectURL(blob);
          clearPending();
          setPending({
            kind: 'VOICE',
            mime,
            dataBase64,
            sizeBytes: blob.size,
            durationSeconds,
            previewUrl,
          });
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Unable to encode voice note.');
        }
      };

      recorder.start(250);
      timerRef.current = window.setInterval(() => {
        const elapsed = Math.floor((Date.now() - startedAtRef.current) / 1000);
        const remaining = Math.max(0, MAX_VOICE_SECONDS - elapsed);
        setSecondsLeft(remaining);
        if (remaining <= 0) {
          stopVoiceRecording();
        }
      }, 250);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Microphone permission denied.');
      setRecording(false);
    }
  };

  const handleSendPending = async () => {
    if (!pending) return;
    setBusy(true);
    setError(null);
    const clientId = pendingClientIdRef.current ?? crypto.randomUUID();
    pendingClientIdRef.current = clientId;

    const payload = {
      kind: pending.kind,
      mime: pending.mime,
      dataBase64: pending.dataBase64,
      durationSeconds: pending.durationSeconds,
      clientId,
      offlineCreatedAt: typeof navigator !== 'undefined' && !navigator.onLine ? new Date().toISOString() : null,
      verdictClientId,
    };

    try {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueAttachment({
          eventId,
          attachmentKind: pending.kind,
          mime: pending.mime,
          dataBase64: pending.dataBase64,
          durationSeconds: pending.durationSeconds,
          verdictClientId,
          clientId,
        });
        clearPending();
        onAttachmentDone(true);
        return;
      }

      await postEventAttachment(eventId, payload);
      clearPending();
      onAttachmentDone(false);
    } catch (err) {
      if (err instanceof NetworkOfflineError) {
        await enqueueAttachment({
          eventId,
          attachmentKind: pending.kind,
          mime: pending.mime,
          dataBase64: pending.dataBase64,
          durationSeconds: pending.durationSeconds,
          verdictClientId,
          clientId,
        });
        clearPending();
        onAttachmentDone(true);
      } else if (err instanceof ApiError) {
        setError(err.detail);
      } else {
        setError(err instanceof Error ? err.message : 'Unable to upload attachment.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => void handlePhotoChange(e)}
        style={{ display: 'none' }}
      />

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
        <button
          type="button"
          className="vd-btn vd-btn-secondary"
          disabled={busy || recording}
          onClick={() => fileInputRef.current?.click()}
          style={{ minHeight: '38px' }}
        >
          <Camera size={15} strokeWidth={1.75} aria-hidden="true" />
          <span>{t('attachPhoto')}</span>
        </button>

        {!recording ? (
          <button
            type="button"
            className="vd-btn vd-btn-secondary"
            disabled={busy}
            onClick={() => void startVoiceRecording()}
            style={{ minHeight: '38px' }}
          >
            <Mic size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>{t('recordVoice')}</span>
          </button>
        ) : (
          <button
            type="button"
            className="vd-btn vd-btn-destructive"
            onClick={stopVoiceRecording}
            style={{ minHeight: '38px' }}
          >
            <Square size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>
              {t('stopRecording')} ({secondsLeft}s)
            </span>
          </button>
        )}
      </div>

      {error && (
        <div
          role="alert"
          style={{
            padding: '8px 10px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--rose-danger)',
            background: 'var(--rose-tint)',
            color: 'var(--rose-danger)',
            fontSize: '0.78rem',
          }}
        >
          {error}
        </div>
      )}

      {pending && (
        <div
          style={{
            padding: '10px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-glass)',
            background: 'var(--bg-card)',
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          }}
        >
          {pending.kind === 'PHOTO' ? (
            <img
              src={pending.previewUrl}
              alt="Compressed field preview"
              style={{
                maxWidth: '100%',
                maxHeight: '160px',
                objectFit: 'contain',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-subtle)',
              }}
            />
          ) : (
            <audio controls src={pending.previewUrl} style={{ width: '100%' }} />
          )}

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '8px',
              flexWrap: 'wrap',
              fontSize: '0.74rem',
              color: 'var(--text-muted)',
            }}
          >
            <span className="vd-mono">
              {pending.mime} · {Math.round(pending.sizeBytes / 1024)} KB
              {pending.durationSeconds ? ` · ${pending.durationSeconds}s` : ''}
            </span>
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                className="vd-btn vd-btn-secondary"
                disabled={busy}
                onClick={clearPending}
                style={{ height: '32px', padding: '0 10px', fontSize: '0.76rem' }}
              >
                <Trash2 size={13} strokeWidth={1.75} />
                <span>{t('discard')}</span>
              </button>
              <button
                type="button"
                className="vd-btn vd-btn-primary"
                disabled={busy}
                onClick={() => void handleSendPending()}
                style={{ height: '32px', padding: '0 10px', fontSize: '0.76rem' }}
              >
                <Send size={13} strokeWidth={1.75} />
                <span>{busy ? 'Sending…' : t('sendAttachment')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
