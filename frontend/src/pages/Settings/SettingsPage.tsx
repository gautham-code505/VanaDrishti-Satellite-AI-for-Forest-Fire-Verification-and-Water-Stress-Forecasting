import React, { useState } from 'react';
import { Settings, Save, Shield, Radio, Bell, Key, RefreshCw } from 'lucide-react';

export const SettingsPage: React.FC = () => {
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px', maxWidth: '800px' }}>
      {/* Title */}
      <div className="glass-panel" style={{
        padding: '20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <Settings size={26} color="var(--emerald-primary)" />
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-main)', margin: 0 }}>
              System Settings & Officer Configuration
            </h2>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
              Telemetry polling frequencies, AI alert thresholds, and security parameters
            </p>
          </div>
        </div>
      </div>

      {/* Settings Form */}
      <form onSubmit={handleSave} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        {/* Telemetry Polling */}
        <div className="glass-panel" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, color: 'var(--text-main)' }}>
            <Radio size={18} color="var(--cyan-ai)" />
            <span>Satellite & Drone Grid Telemetry Frequency</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <input
              type="range"
              min="1"
              max="30"
              value={telemetryInterval}
              onChange={(e) => setTelemetryInterval(Number(e.target.value))}
              style={{ flex: 1, accentColor: 'var(--emerald-primary)' }}
            />
            <span style={{ fontWeight: 700, color: 'var(--emerald-primary)', minWidth: '80px' }}>
              Every {telemetryInterval}s
            </span>
          </div>
        </div>

        {/* AI Confidence Threshold */}
        <div className="glass-panel" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, color: 'var(--text-main)' }}>
            <Shield size={18} color="var(--rose-danger)" />
            <span>AI Risk Engine Alert Trigger Threshold</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <input
              type="range"
              min="50"
              max="99"
              value={aiConfidenceThreshold}
              onChange={(e) => setAiConfidenceThreshold(Number(e.target.value))}
              style={{ flex: 1, accentColor: 'var(--rose-danger)' }}
            />
            <span style={{ fontWeight: 700, color: 'var(--rose-danger)', minWidth: '80px' }}>
              {aiConfidenceThreshold}% Risk
            </span>
          </div>
        </div>

        {/* Audio Alerts */}
        <div className="glass-panel" style={{ padding: '20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700, color: 'var(--text-main)' }}>
            <Bell size={18} color="var(--amber-warning)" />
            <span>Enable Emergency Audio Sirens on High Anomaly</span>
          </div>
          <input
            type="checkbox"
            checked={enableSound}
            onChange={(e) => setEnableSound(e.target.checked)}
            style={{ width: '20px', height: '20px', accentColor: 'var(--emerald-primary)', cursor: 'pointer' }}
          />
        </div>

        {/* Save Button */}
        <button
          type="submit"
          style={{
            background: savedSuccess ? 'var(--emerald-primary)' : 'linear-gradient(90deg, #10b981 0%, #06b6d4 100%)',
            color: '#090d16',
            border: 'none',
            padding: '12px',
            borderRadius: 'var(--radius-sm)',
            fontWeight: 800,
            fontSize: '0.9rem',
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
          }}
        >
          <Save size={18} />
          <span>{savedSuccess ? 'SETTINGS SAVED SUCCESSFULLY!' : 'SAVE SYSTEM CONFIGURATION'}</span>
        </button>
      </form>
    </div>
  );
};
