import React, { useState, useEffect } from 'react';
import { ShieldAlert, Bell, Flame, Activity, Radio, User } from 'lucide-react';

interface HeaderProps {
  activeIncidentsCount: number;
  verifiedAlertsCount?: number | null;
}

export const Header: React.FC<HeaderProps> = ({
  activeIncidentsCount,
  verifiedAlertsCount = null,
}) => {
  const [timeString, setTimeString] = useState<string>('');

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setTimeString(now.toUTCString().replace('GMT', 'UTC'));
    };
    updateClock();
    const interval = setInterval(updateClock, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <header className="vd-header">
      {/* Brand Title & Status */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', minWidth: 0 }}>
        <div style={{
          width: '42px',
          height: '42px',
          borderRadius: '12px',
          background: 'linear-gradient(135deg, #10b981 0%, #06b6d4 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 0 20px rgba(16, 185, 129, 0.4)',
          flexShrink: 0,
        }}>
          <Flame size={24} color="#090d16" />
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <h1 style={{ fontSize: '1.25rem', lineHeight: 1.2, fontWeight: 800, color: 'var(--text-main)', margin: 0 }}>
              VanaDrishti <span style={{ color: 'var(--cyan-ai)' }}>AI</span>
            </h1>
            <span className="badge badge-ai" style={{ fontSize: '0.65rem' }}>
              WESTERN GHATS
            </span>
          </div>
          <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
            Emergency Command Intelligence & Officer Decision System
          </p>
        </div>
      </div>

      {/* Center Live Telemetry Status */}
      <div className="vd-header-telemetry">
        <div className="glass-panel" style={{ padding: '6px 12px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
          <Radio size={14} color="var(--emerald-primary)" style={{ animation: 'pulse 1.5s infinite', flexShrink: 0 }} />
          <span style={{ color: 'var(--text-muted)' }}>Satellite &amp; Drone Grid:</span>
          <span style={{ color: 'var(--emerald-primary)', fontWeight: 600 }}>ONLINE (99.8%)</span>
        </div>

        <div className="glass-panel" style={{ padding: '6px 12px', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
          <Activity size={14} color="var(--amber-warning)" style={{ flexShrink: 0 }} />
          {verifiedAlertsCount !== null ? (
            <>
              <span style={{ color: 'var(--text-muted)' }}>Verified Fires:</span>
              <span style={{ color: 'var(--rose-danger)', fontWeight: 700 }}>{verifiedAlertsCount} ALERTS</span>
            </>
          ) : (
            <>
              <span style={{ color: 'var(--text-muted)' }}>Active Incidents:</span>
              <span style={{ color: 'var(--rose-danger)', fontWeight: 700 }}>{activeIncidentsCount} SITES</span>
            </>
          )}
        </div>
      </div>

      {/* Right Clock & Officer Profile */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
        <div style={{ textAlign: 'right', fontFamily: 'var(--font-mono)', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
          <div>LIVE COMMAND TIME</div>
          <div style={{ color: 'var(--text-main)', fontWeight: 600 }}>{timeString || 'FETCHING...'}</div>
        </div>

        <button style={{
          background: 'rgba(255, 255, 255, 0.05)',
          border: '1px solid var(--border-glass)',
          width: '38px',
          height: '38px',
          borderRadius: '10px',
          color: 'var(--text-main)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          position: 'relative',
        }}>
          <Bell size={18} />
          <span style={{
            position: 'absolute',
            top: '6px',
            right: '6px',
            width: '8px',
            height: '8px',
            borderRadius: '50%',
            background: 'var(--rose-danger)',
          }}></span>
        </button>

        <div style={{
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: '4px 12px 4px 6px',
          borderRadius: '20px',
          background: 'rgba(255, 255, 255, 0.04)',
          border: '1px solid var(--border-glass)',
        }}>
          <div style={{
            width: '30px',
            height: '30px',
            borderRadius: '50%',
            background: 'var(--cyan-ai)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#000',
            fontWeight: 700,
          }}>
            <User size={16} />
          </div>
          <div>
            <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-main)' }}>Chief Cmdr. Gautham</div>
            <div style={{ fontSize: '0.65rem', color: 'var(--emerald-primary)' }}>Sector Alpha HQ</div>
          </div>
        </div>
      </div>
    </header>
  );
};
