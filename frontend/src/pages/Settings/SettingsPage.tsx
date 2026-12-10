import React, { useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { useAuth } from '../../contexts/AuthContext';
import { subscribeOutbox } from '../../services/offlineOutbox';
import { FIELD_LANGUAGES, FieldLang, useFieldI18n } from '../../i18n/useFieldI18n';

export const SettingsPage: React.FC = () => {
  const { user } = useAuth();
  const { lang, setLang } = useFieldI18n();
  const [hasOtherUsersWaiting, setHasOtherUsersWaiting] = useState<boolean>(false);

  useEffect(() => {
    return subscribeOutbox((snap) => {
      setHasOtherUsersWaiting(
        snap.items.some((item) => item.userId !== (user?.id ?? ''))
      );
    });
  }, [user?.id]);
  const [telemetryInterval, setTelemetryInterval] = useState<number>(5);
  const [enableSound, setEnableSound] = useState<boolean>(true);
  const [aiConfidenceThreshold, setAiConfidenceThreshold] = useState<number>(85);
  const [savedSuccess, setSavedSuccess] = useState<boolean>(false);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    setSavedSuccess(true);
    setTimeout(() => setSavedSuccess(false), 2000);
  };

  return (
    <div className="vd-page" style={{ maxWidth: '800px' }}>
      <PageHeader
        title="System Configuration"
        subtitle="Telemetry polling intervals, alert confidence thresholds, and local notification settings."
      />

      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="vd-surface" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <label htmlFor="field-lang-select" style={{ fontWeight: 600, color: 'var(--text-main)', fontSize: '0.9rem' }}>
            Field App Language (My Beat &amp; Verdicts)
          </label>
          <select
            id="field-lang-select"
            className="vd-select"
            value={lang}
            onChange={(e) => setLang(e.target.value as FieldLang)}
            style={{ maxWidth: '280px', height: '38px' }}
          >
            {FIELD_LANGUAGES.map((item) => (
              <option key={item.code} value={item.code}>
                {item.label}
              </option>
            ))}
          </select>
          <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            Saved in localStorage (&quot;vd-lang&quot;). Non-English translations are machine drafts.
          </span>
          {hasOtherUsersWaiting && (
            <div
              role="status"
              style={{
                padding: '8px 12px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--amber-warning)',
                background: 'var(--amber-tint)',
                color: 'var(--amber-warning)',
                fontSize: '0.8rem',
                fontWeight: 600,
              }}
            >
              Items waiting for another user
            </div>
          )}
        </div>

        <div className="vd-surface" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <label htmlFor="telemetry-interval" style={{ fontWeight: 600, color: 'var(--text-main)', fontSize: '0.9rem' }}>
            Satellite &amp; Telemetry Refresh Interval
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <input
              id="telemetry-interval"
              type="range"
              min="1"
              max="30"
              value={telemetryInterval}
              onChange={(e) => setTelemetryInterval(Number(e.target.value))}
              style={{ flex: 1, accentColor: 'var(--emerald-primary)', padding: 0, border: 'none' }}
            />
            <span className="vd-mono" style={{ fontWeight: 600, color: 'var(--emerald-primary)', minWidth: '72px' }}>
              Every {telemetryInterval}s
            </span>
          </div>
        </div>

        <div className="vd-surface" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <label htmlFor="ai-threshold" style={{ fontWeight: 600, color: 'var(--text-main)', fontSize: '0.9rem' }}>
            AI Risk Alert Trigger Threshold
          </label>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <input
              id="ai-threshold"
              type="range"
              min="50"
              max="99"
              value={aiConfidenceThreshold}
              onChange={(e) => setAiConfidenceThreshold(Number(e.target.value))}
              style={{ flex: 1, accentColor: 'var(--rose-danger)', padding: 0, border: 'none' }}
            />
            <span className="vd-mono" style={{ fontWeight: 600, color: 'var(--rose-danger)', minWidth: '72px' }}>
              {aiConfidenceThreshold}% risk
            </span>
          </div>
        </div>

        <div className="vd-surface" style={{ padding: '20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <label htmlFor="enable-audio" style={{ fontWeight: 600, color: 'var(--text-main)', fontSize: '0.9rem' }}>
            Enable Audio Alert on High Anomaly
          </label>
          <input
            id="enable-audio"
            type="checkbox"
            checked={enableSound}
            onChange={(e) => setEnableSound(e.target.checked)}
            style={{ width: '20px', height: '20px', accentColor: 'var(--emerald-primary)', cursor: 'pointer' }}
          />
        </div>

        <div>
          <button type="submit" className="vd-btn vd-btn-primary">
            <Save size={16} strokeWidth={1.75} aria-hidden="true" />
            <span>{savedSuccess ? 'Configuration saved' : 'Save configuration'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
