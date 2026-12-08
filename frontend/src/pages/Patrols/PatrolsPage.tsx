import React, { FormEvent, useEffect, useMemo, useState } from 'react';
import { BrainCircuit, CalendarDays, CheckCircle2, ClipboardPlus, MapPinned, Pencil, ShieldCheck } from 'lucide-react';
import { Beat, Patrol, PatrolRecommendation, PatrolStatus } from '../../types/patrol';
import { assignBeat, createPatrol, getPatrolRecommendation, listBeats, listPatrolHistory, listPatrols, updatePatrol } from '../../services/patrolService';

const panel: React.CSSProperties = { background: 'var(--bg-card)', border: '1px solid var(--border-glass)', borderRadius: 'var(--radius-md)', padding: '18px' };
const emptyRecommendation: PatrolRecommendation = { recommendation: 'Load patrol data to receive a route recommendation.', generatedAt: '' };

export const PatrolsPage: React.FC = () => {
  const [patrols, setPatrols] = useState<Patrol[]>([]);
  const [beats, setBeats] = useState<Beat[]>([]);
  const [history, setHistory] = useState<Patrol[]>([]);
  const [recommendation, setRecommendation] = useState<PatrolRecommendation>(emptyRecommendation);
  const [editing, setEditing] = useState<Patrol | null>(null);
  const [error, setError] = useState('');

  const refresh = async () => {
    try {
      const [patrolData, beatData, historyData, aiData] = await Promise.all([listPatrols(), listBeats(), listPatrolHistory(), getPatrolRecommendation()]);
      setPatrols(patrolData); setBeats(beatData); setHistory(historyData); setRecommendation(aiData); setError('');
    } catch { setError('Patrol service is unavailable. Start the backend to manage patrols.'); }
  };
  useEffect(() => { refresh(); }, []);

  const calendar = useMemo(() => patrols.reduce<Record<string, Patrol[]>>((acc, patrol) => {
    const day = patrol.scheduledFor.slice(0, 10); (acc[day] ||= []).push(patrol); return acc;
  }, {}), [patrols]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    const payload = { name: String(form.get('name')), officerName: String(form.get('officerName')), scheduledFor: new Date(String(form.get('scheduledFor'))).toISOString(), beatId: String(form.get('beatId')) || undefined, notes: String(form.get('notes')) };
    try {
      if (editing) await updatePatrol(editing.id, payload); else await createPatrol(payload);
      setEditing(null); formEl.reset(); await refresh();
    } catch { setError('Unable to save the patrol. Check the selected beat and backend service.'); }
  };
  const setStatus = async (patrol: Patrol, status: PatrolStatus) => { try { await updatePatrol(patrol.id, { status }); await refresh(); } catch { setError('Unable to update patrol status.'); } };
  const reassign = async (patrol: Patrol, beatId: string) => { try { await assignBeat({ patrolId: patrol.id, beatId, notes: 'Updated from Patrol Management' }); await refresh(); } catch { setError('Unable to assign beat.'); } };

  return <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
    <header style={{ ...panel, display: 'flex', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap', alignItems: 'center' }}><div><p style={{ margin: 0, color: 'var(--emerald-primary)', fontWeight: 800, fontSize: 12 }}>FIELD OPERATIONS</p><h2 style={{ margin: '4px 0', fontSize: 24 }}>Patrol Management</h2><span style={{ color: 'var(--text-muted)', fontSize: 13 }}>Assign beats, track patrol status, and plan daily coverage.</span></div><span className="badge badge-safe">{patrols.filter(p => p.status === 'ACTIVE').length} ACTIVE PATROLS</span></header>
    {error && <div style={{ color: 'var(--amber-warning)', fontSize: 13 }}>{error}</div>}

    <div style={{ ...panel, borderColor: 'var(--cyan-glow)', display: 'flex', gap: 12 }}><BrainCircuit color="var(--cyan-ai)" /><div><strong>AI Patrol Recommendation</strong><p style={{ margin: '5px 0 0', color: 'var(--text-muted)' }}>{recommendation.recommendation}</p></div></div>

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
<form key={editing?.id || 'new'} onSubmit={submit} style={{ ...panel, display: 'grid', gap: 10 }}><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><ClipboardPlus size={18} color="var(--emerald-primary)" /><strong>{editing ? 'Edit Patrol' : 'Create Patrol'}</strong></div><input required name="name" defaultValue={editing?.name} placeholder="Patrol name" /><input required name="officerName" defaultValue={editing?.officerName} placeholder="Officer name" /><input required name="scheduledFor" type="datetime-local" defaultValue={editing?.scheduledFor?.slice(0, 16)} /><select required name="beatId" defaultValue={editing?.beatId || ''}><option value="">Assign a beat</option>{beats.map(beat => <option key={beat.id} value={beat.id}>{beat.name} · {beat.sector}</option>)}</select><textarea name="notes" defaultValue={editing?.notes} placeholder="Operational notes" rows={2} /><div style={{ display: 'flex', gap: 8 }}><button className="btn-primary" type="submit">{editing ? 'SAVE CHANGES' : 'CREATE PATROL'}</button>{editing && <button type="button" onClick={() => setEditing(null)}>CANCEL</button>}</div></form>
      <div style={panel}><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><MapPinned size={18} color="var(--amber-warning)" /><strong>Beat Assignment</strong></div><div style={{ display: 'grid', gap: 10, marginTop: 12 }}>{beats.map(beat => <div key={beat.id} style={{ padding: 10, background: 'var(--bg-subtle)', border: '1px solid var(--border-glass)', borderRadius: 8 }}><strong>{beat.name}</strong><div style={{ color: 'var(--text-muted)', fontSize: 12 }}>{beat.sector} · {beat.riskLevel}</div><div style={{ color: 'var(--text-dim)', fontSize: 12, marginTop: 4 }}>{beat.description}</div></div>)}</div></div>
    </div>

    <section style={panel}><h3 style={{ marginTop: 0 }}>Patrol List & Status</h3><div style={{ overflowX: 'auto' }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}><thead><tr style={{ color: 'var(--text-dim)', textAlign: 'left' }}><th>Patrol</th><th>Officer</th><th>Beat</th><th>Schedule</th><th>Status</th><th>Actions</th></tr></thead><tbody>{patrols.map(patrol => <tr key={patrol.id} style={{ borderTop: '1px solid var(--border-glass)' }}><td><strong>{patrol.name}</strong></td><td>{patrol.officerName}</td><td><select value={patrol.beatId || ''} onChange={e => reassign(patrol, e.target.value)}>{beats.map(beat => <option key={beat.id} value={beat.id}>{beat.name}</option>)}</select></td><td>{new Date(patrol.scheduledFor).toLocaleString()}</td><td><span className={patrol.status === 'COMPLETED' ? 'badge badge-safe' : patrol.status === 'ACTIVE' ? 'badge badge-ai' : 'badge badge-warning'}>{patrol.status}</span></td><td style={{ display: 'flex', gap: 6, padding: '8px 0' }}><button onClick={() => setEditing(patrol)} title="Edit patrol"><Pencil size={14} /></button>{patrol.status !== 'ACTIVE' && <button onClick={() => setStatus(patrol, 'ACTIVE')}>START</button>}{patrol.status !== 'COMPLETED' && <button onClick={() => setStatus(patrol, 'COMPLETED')}>COMPLETE</button>}</td></tr>)}</tbody></table></div></section>

    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}><section style={panel}><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><CalendarDays size={18} color="var(--cyan-ai)" /><h3 style={{ margin: 0 }}>Patrol Calendar</h3></div>{Object.entries(calendar).map(([day, items]) => <div key={day} style={{ marginTop: 12 }}><strong>{day}</strong>{items.map(item => <div key={item.id} style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 4 }}>{item.name} · {item.status}</div>)}</div>)}</section><section style={panel}><div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><CheckCircle2 size={18} color="var(--emerald-primary)" /><h3 style={{ margin: 0 }}>Patrol History</h3></div>{history.length ? history.map(item => <div key={item.id} style={{ marginTop: 12, color: 'var(--text-muted)', fontSize: 13 }}><strong style={{ color: 'var(--text-main)' }}>{item.name}</strong> · {item.officerName}<br />Completed: {new Date(item.updatedAt).toLocaleString()}</div>) : <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>No completed patrols yet.</p>}</section></div>
  </div>;
};
