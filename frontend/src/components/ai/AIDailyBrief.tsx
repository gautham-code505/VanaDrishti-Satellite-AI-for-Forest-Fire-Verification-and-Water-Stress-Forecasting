import React from 'react';
import { BrainCircuit, CheckSquare, HeartPulse, PawPrint, ShieldAlert, Sun, Wind } from 'lucide-react';
import { DailyBrief } from '../../types/dailyBrief';

interface AIDailyBriefProps {
  brief: DailyBrief;
}

const briefCardStyle: React.CSSProperties = {
  background: 'var(--bg-card)', border: '1px solid var(--border-glass)', borderRadius: 'var(--radius-md)', padding: '16px', minWidth: 0,
};

export const AIDailyBrief: React.FC<AIDailyBriefProps> = ({ brief }) => (
  <section style={{ ...briefCardStyle, padding: '20px', display: 'flex', flexDirection: 'column', gap: '18px' }} aria-label="AI Daily Brief">
    <header style={{ display: 'flex', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
      <div>
        <p style={{ margin: 0, color: 'var(--emerald-primary)', fontSize: '12px', fontWeight: 800, letterSpacing: '0.08em' }}>AI DAILY BRIEF</p>
        <h2 style={{ margin: '5px 0 0', fontFamily: 'var(--font-heading)', fontSize: '24px' }}>{brief.greeting}</h2>
      </div>
      <span style={{ color: 'var(--text-muted)', fontSize: '12px' }}>{brief.date}{brief.summaryCached ? ' · briefing cached today' : ''}</span>
    </header>

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '12px' }}>
      <div style={briefCardStyle}><Sun size={18} color="var(--amber-warning)" /><strong style={{ display: 'block', marginTop: 10 }}>Current Weather</strong><span style={{ color: 'var(--text-muted)', fontSize: 13 }}>{brief.weather.temperatureCelsius}°C · {brief.weather.humidityPercent}% humidity<br />{brief.weather.windSpeedKmh} km/h {brief.weather.windDirection}</span></div>
      <div style={briefCardStyle}><ShieldAlert size={18} color="var(--rose-danger)" /><strong style={{ display: 'block', marginTop: 10 }}>Fire Risk Level</strong><span style={{ color: 'var(--rose-danger)', fontWeight: 800 }}>{brief.fireRiskLevel} · {brief.fireRiskScore}/100</span></div>
      <div style={briefCardStyle}><HeartPulse size={18} color="var(--emerald-primary)" /><strong style={{ display: 'block', marginTop: 10 }}>Forest Health Score</strong><span style={{ color: 'var(--emerald-primary)', fontWeight: 800 }}>{brief.forestHealthScore}/100</span></div>
      <div style={briefCardStyle}><Wind size={18} color="var(--cyan-ai)" /><strong style={{ display: 'block', marginTop: 10 }}>Patrol Summary</strong><span style={{ color: 'var(--text-muted)', fontSize: 13 }}>{brief.patrolSummary}</span></div>
    </div>

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '12px' }}>
      <div style={briefCardStyle}><PawPrint size={18} color="var(--amber-warning)" /><strong style={{ display: 'block', marginTop: 10 }}>Wildlife Alert Summary</strong><p style={{ color: 'var(--text-muted)', marginBottom: 0, fontSize: 13, lineHeight: 1.5 }}>{brief.wildlifeAlertSummary}</p></div>
      <div style={briefCardStyle}><CheckSquare size={18} color="var(--cyan-ai)" /><strong style={{ display: 'block', marginTop: 10 }}>Pending Tasks</strong><ul style={{ color: 'var(--text-muted)', margin: '8px 0 0', paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>{brief.pendingTasks.map(task => <li key={task}>{task}</li>)}</ul></div>
    </div>

    <div style={{ background: 'rgba(6, 182, 212, 0.10)', border: '1px solid var(--cyan-glow)', borderRadius: 'var(--radius-md)', padding: '16px', display: 'flex', gap: '12px' }}>
      <BrainCircuit size={22} color="var(--cyan-ai)" style={{ flex: '0 0 auto' }} /><div><strong>AI Recommendation</strong><p style={{ margin: '6px 0 0', color: 'var(--text-muted)', lineHeight: 1.5 }}>{brief.aiRecommendation}</p></div>
    </div>
  </section>
);
