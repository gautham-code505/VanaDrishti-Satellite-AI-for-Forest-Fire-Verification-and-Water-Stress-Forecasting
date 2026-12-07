import React from 'react';
import { FileText, Download, TrendingUp, BarChart2, ShieldCheck, Calendar } from 'lucide-react';

export const ReportsPage: React.FC = () => {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header */}
      <div className="glass-panel" style={{
        padding: '20px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          <FileText size={26} color="var(--cyan-ai)" />
          <div>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, color: 'var(--text-main)', margin: 0 }}>
              Tactical Analytics & Post-Mortem Intelligence
            </h2>
            <p style={{ fontSize: '0.75rem', color: 'var(--text-muted)', margin: 0 }}>
              Wildfire burn area stats, AI model accuracy auditing, and downloadable officer summaries
            </p>
          </div>
        </div>

        <button style={{
          background: 'linear-gradient(90deg, #06b6d4 0%, #10b981 100%)',
          color: '#090d16',
          border: 'none',
          padding: '8px 16px',
          borderRadius: 'var(--radius-sm)',
          fontWeight: 800,
          fontSize: '0.8rem',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
        }}>
          <Download size={16} />
          <span>EXPORT EXECUTIVE PDF</span>
        </button>
      </div>

      {/* Analytics Metric Highlights */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '16px' }}>
        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>SEASONAL BURN AREA</span>
            <TrendingUp size={18} color="var(--rose-danger)" />
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 800, color: 'var(--text-main)', margin: '8px 0' }}>
            181 Hectares
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--emerald-primary)' }}>
            -34% containment time vs 2025 baseline
          </span>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>AI PREDICTION ACCURACY</span>
            <ShieldCheck size={18} color="var(--cyan-ai)" />
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 800, color: 'var(--cyan-ai)', margin: '8px 0' }}>
            96.4%
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
            Evaluated on 48 historical Western Ghats anomalies
          </span>
        </div>

        <div className="glass-panel" style={{ padding: '20px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>AVG RESPONSE ETA</span>
            <Calendar size={18} color="var(--amber-warning)" />
          </div>
          <div style={{ fontSize: '1.8rem', fontWeight: 800, color: 'var(--text-main)', margin: '8px 0' }}>
            8.2 Minutes
          </div>
          <span style={{ fontSize: '0.75rem', color: 'var(--amber-warning)' }}>
            Aerial Tanker + Sentinel Drone patrol dispatch
          </span>
        </div>
      </div>

      {/* Post Mortem Logs Table */}
      <div className="glass-panel" style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
        <h3 style={{ fontSize: '1rem', fontWeight: 700, color: 'var(--text-main)' }}>
          Historical Emergency Incident Logs
        </h3>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.82rem', textAlign: 'left' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid var(--border-glass)', color: 'var(--text-muted)' }}>
                <th style={{ padding: '10px' }}>DATE</th>
                <th style={{ padding: '10px' }}>INCIDENT CODE</th>
                <th style={{ padding: '10px' }}>SECTOR</th>
                <th style={{ padding: '10px' }}>AI RISK SCORE</th>
                <th style={{ padding: '10px' }}>OUTCOME</th>
                <th style={{ padding: '10px' }}>REPORT</th>
              </tr>
            </thead>
            <tbody>
              <tr style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.04)' }}>
                <td style={{ padding: '10px', color: 'var(--text-muted)' }}>2026-03-18</td>
                <td style={{ padding: '10px', fontWeight: 700, color: 'var(--text-main)' }}>MUD-MASINAGUDI-FIRE</td>
                <td style={{ padding: '10px' }}>Mudumalai TR - Masinagudi</td>
                <td style={{ padding: '10px', color: 'var(--rose-danger)', fontWeight: 700 }}>68%</td>
                <td style={{ padding: '10px' }}><span className="badge badge-safe">CONTAINED</span></td>
                <td style={{ padding: '10px' }}><button style={{ background: 'transparent', border: '1px solid var(--border-glass)', color: 'var(--cyan-ai)', padding: '4px 8px', borderRadius: '4px', cursor: 'pointer', fontSize: '0.75rem' }}>VIEW LOG</button></td>
              </tr>
              <tr style={{ borderBottom: '1px solid rgba(255, 255, 255, 0.04)' }}>
                <td style={{ padding: '10px', color: 'var(--text-muted)' }}>2026-03-15</td>
                <td style={{ padding: '10px', fontWeight: 700, color: 'var(--text-main)' }}>MUD-KARGUDI-SMOULDER</td>
                <td style={{ padding: '10px' }}>Mudumalai TR - Kargudi</td>
                <td style={{ padding: '10px', color: 'var(--amber-warning)', fontWeight: 700 }}>53%</td>
                <td style={{ padding: '10px' }}><span className="badge badge-safe">RESOLVED</span></td>
                <td style={{ padding: '10px' }}><button style={{ background: 'transparent', border: '1px solid var(--border-glass)', color: 'var(--cyan-ai)', padding: '4px 8px', borderRadius: '4px', cursor: 'pointer', fontSize: '0.75rem' }}>VIEW LOG</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
