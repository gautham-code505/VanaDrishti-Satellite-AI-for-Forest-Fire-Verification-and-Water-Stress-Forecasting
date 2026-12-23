import React, { useEffect, useState } from 'react';
import type { EventAttachment } from '../../types/events';
import { fetchAttachmentBlobUrl } from '../../services/eventsService';
import { useFieldI18n } from '../../i18n/useFieldI18n';

interface AttachmentItemProps {
  att: EventAttachment;
}

const AttachmentItem: React.FC<AttachmentItemProps> = ({ att }) => {
  const { t } = useFieldI18n();
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let createdUrl: string | null = null;
    setError(null);
    fetchAttachmentBlobUrl(att.id)
      .then((url) => {
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setBlobUrl(url);
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : t('loadAttachmentError'));
        }
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [att.id, t]);

  return (
    <div
      style={{
        padding: '8px 10px',
        borderRadius: 'var(--radius-sm)',
        border: '1px solid var(--border-glass)',
        background: 'var(--bg-surface)',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          gap: '8px',
          fontSize: '0.74rem',
          color: 'var(--text-muted)',
        }}
      >
        <span className="vd-mono">
          {att.kind} · {att.username} · {Math.round(att.sizeBytes / 1024)} KB
          {att.durationSeconds ? ` · ${att.durationSeconds}s` : ''}
        </span>
        <span>
          {new Date(att.at).toLocaleString('en-IN', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          })}
        </span>
      </div>

      {error ? (
        <span style={{ fontSize: '0.76rem', color: 'var(--rose-danger)' }}>{error}</span>
      ) : !blobUrl ? (
        <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>{t('loadingLabel')}</span>
      ) : att.kind === 'PHOTO' ? (
        <img
          src={blobUrl}
          alt={`Field attachment ${att.id}`}
          style={{
            maxWidth: '100%',
            maxHeight: '220px',
            objectFit: 'contain',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-subtle)',
          }}
        />
      ) : (
        <audio controls src={blobUrl} style={{ width: '100%' }} />
      )}
    </div>
  );
};

interface EventAttachmentsListProps {
  attachments: EventAttachment[];
}

export const EventAttachmentsList: React.FC<EventAttachmentsListProps> = ({
  attachments,
}) => {
  const { t } = useFieldI18n();

  return (
    <div>
      <h4
        style={{
          margin: '0 0 8px',
          fontSize: '0.74rem',
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          color: 'var(--text-muted)',
        }}
      >
        {t('attachmentsTitle')} ({attachments.length})
      </h4>
      {attachments.length === 0 ? (
        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-muted)' }}>
          {t('noAttachments')}
        </p>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {attachments.map((att) => (
            <AttachmentItem key={att.id} att={att} />
          ))}
        </div>
      )}
    </div>
  );
};
