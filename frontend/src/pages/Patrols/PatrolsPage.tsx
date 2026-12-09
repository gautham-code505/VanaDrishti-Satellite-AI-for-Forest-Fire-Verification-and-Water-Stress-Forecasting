import React, { FormEvent, useEffect, useMemo, useState } from 'react';
import { Check, Pencil, Play } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';
import { Beat, Patrol, PatrolRecommendation, PatrolStatus } from '../../types/patrol';
import {
  assignBeat,
  createPatrol,
  getPatrolRecommendation,
  listBeats,
  listPatrolHistory,
  listPatrols,
  updatePatrol,
} from '../../services/patrolService';

const emptyRecommendation: PatrolRecommendation = {
  recommendation: 'Load patrol data to receive a route recommendation.',
  generatedAt: '',
};

export const PatrolsPage: React.FC = () => {
  const [patrols, setPatrols] = useState<Patrol[]>([]);
  const [beats, setBeats] = useState<Beat[]>([]);
  const [history, setHistory] = useState<Patrol[]>([]);
  const [recommendation, setRecommendation] = useState<PatrolRecommendation>(emptyRecommendation);
  const [editing, setEditing] = useState<Patrol | null>(null);
  const [error, setError] = useState('');

  const refresh = async () => {
    try {
      const [patrolData, beatData, historyData, aiData] = await Promise.all([
        listPatrols(),
        listBeats(),
        listPatrolHistory(),
        getPatrolRecommendation(),
      ]);
      setPatrols(patrolData);
      setBeats(beatData);
      setHistory(historyData);
      setRecommendation(aiData);
      setError('');
    } catch {
      setError('Patrol service is unavailable. Start the backend to manage patrols.');
    }
  };

  useEffect(() => {
    refresh();
  }, []);

  const calendar = useMemo(
    () =>
      patrols.reduce<Record<string, Patrol[]>>((acc, patrol) => {
        const day = patrol.scheduledFor.slice(0, 10);
        (acc[day] ||= []).push(patrol);
        return acc;
      }, {}),
    [patrols]
  );

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    const payload = {
      name: String(form.get('name')),
      officerName: String(form.get('officerName')),
      scheduledFor: new Date(String(form.get('scheduledFor'))).toISOString(),
      beatId: String(form.get('beatId')) || undefined,
      notes: String(form.get('notes')),
    };
    try {
      if (editing) await updatePatrol(editing.id, payload);
      else await createPatrol(payload);
      setEditing(null);
      formEl.reset();
      await refresh();
    } catch {
      setError('Unable to save the patrol. Check the selected beat and backend service.');
    }
  };

  const setStatus = async (patrol: Patrol, status: PatrolStatus) => {
    try {
      await updatePatrol(patrol.id, { status });
      await refresh();
    } catch {
      setError('Unable to update patrol status.');
    }
  };

  const reassign = async (patrol: Patrol, beatId: string) => {
    try {
      await assignBeat({ patrolId: patrol.id, beatId, notes: 'Updated from Patrol Management' });
      await refresh();
    } catch {
      setError('Unable to assign beat.');
    }
  };

  return (
    <div className="vd-page">
      <PageHeader
        title="Patrol Management"
        subtitle="Assign beats, schedule foot patrols, and track active field coverage."
        actions={
          <StatusDot
            label={`${patrols.filter((p) => p.status === 'ACTIVE').length} active patrols`}
            tone="forest"
          />
        }
      />

      {error && (
        <div role="alert" className="vd-surface" style={{ padding: '12px 16px', borderColor: 'var(--amber-warning)', background: 'var(--amber-tint)', fontSize: '0.84rem' }}>
          {error}
        </div>
      )}

      <div className="vd-surface" style={{ padding: '16px', borderLeft: '3px solid var(--cyan-ai)' }}>
        <div className="vd-small-caps">Route Recommendation</div>
        <p style={{ margin: '6px 0 0', color: 'var(--text-main)', fontSize: '0.88rem' }}>
          {recommendation.recommendation}
        </p>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '24px' }}>
        <form key={editing?.id || 'new'} onSubmit={submit} className="vd-surface" style={{ padding: '20px', display: 'grid', gap: '10px' }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: 0 }}>
            {editing ? 'Edit Patrol' : 'Create Patrol'}
          </h3>
          <input required name="name" defaultValue={editing?.name} placeholder="Patrol name" />
          <input required name="officerName" defaultValue={editing?.officerName} placeholder="Officer name" />
          <input required name="scheduledFor" type="datetime-local" defaultValue={editing?.scheduledFor?.slice(0, 16)} />
          <select required name="beatId" defaultValue={editing?.beatId || ''} className="vd-select">
            <option value="">Assign a beat</option>
            {beats.map((beat) => (
              <option key={beat.id} value={beat.id}>
                {beat.name} · {beat.sector}
              </option>
            ))}
          </select>
          <textarea name="notes" defaultValue={editing?.notes} placeholder="Operational notes" rows={2} />
          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="vd-btn vd-btn-primary" type="submit">
              {editing ? 'Save changes' : 'Create patrol'}
            </button>
            {editing && (
              <button type="button" onClick={() => setEditing(null)} className="vd-btn vd-btn-secondary">
                Cancel
              </button>
            )}
          </div>
        </form>

        <div className="vd-surface" style={{ padding: '20px' }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: '0 0 12px' }}>Beat Assignment</h3>
          <div style={{ display: 'grid', gap: '8px' }}>
            {beats.map((beat) => (
              <div
                key={beat.id}
                style={{
                  padding: '10px 12px',
                  background: 'var(--bg-card)',
                  border: '1px solid var(--border-glass)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>{beat.name}</div>
                <div style={{ color: 'var(--text-muted)', fontSize: '0.78rem' }}>
                  {beat.sector} · {beat.riskLevel}
                </div>
                <div style={{ color: 'var(--text-dim)', fontSize: '0.76rem', marginTop: '4px' }}>
                  {beat.description}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <section className="vd-surface" style={{ padding: '16px' }}>
        <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: '0 0 12px' }}>Patrol List &amp; Status</h3>
        {patrols.length === 0 ? (
          <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', margin: 0 }}>
            No patrols scheduled yet. Use the form above to assign a beat patrol.
          </p>
        ) : (
          <div className="table-wrapper">
            <table className="vd-table">
              <thead>
                <tr>
                  <th scope="col">Patrol</th>
                  <th scope="col">Officer</th>
                  <th scope="col">Beat</th>
                  <th scope="col">Schedule</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {patrols.map((patrol) => (
                  <tr key={patrol.id}>
                    <td data-label="Patrol" style={{ fontWeight: 600 }}>{patrol.name}</td>
                    <td data-label="Officer">{patrol.officerName}</td>
                    <td data-label="Beat">
                      <select
                        aria-label={`Beat for ${patrol.name}`}
                        className="vd-select"
                        value={patrol.beatId || ''}
                        onChange={(e) => reassign(patrol, e.target.value)}
                      >
                        {beats.map((beat) => (
                          <option key={beat.id} value={beat.id}>
                            {beat.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td data-label="Schedule" className="vd-mono" style={{ fontSize: '0.78rem' }}>
                      {patrol.scheduledFor.slice(0, 16).replace('T', ' ')}
                    </td>
                    <td data-label="Status">
                      <StatusDot
                        label={patrol.status}
                        tone={
                          patrol.status === 'COMPLETED'
                            ? 'forest'
                            : patrol.status === 'ACTIVE'
                              ? 'water'
                              : 'warning'
                        }
                      />
                    </td>
                    <td data-label="Actions">
                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          aria-label={`Edit ${patrol.name}`}
                          title="Edit patrol"
                          onClick={() => setEditing(patrol)}
                          className="vd-icon-btn"
                          style={{ width: '32px', height: '32px' }}
                        >
                          <Pencil size={15} strokeWidth={1.75} aria-hidden="true" />
                        </button>
                        {patrol.status !== 'ACTIVE' && (
                          <button
                            type="button"
                            onClick={() => setStatus(patrol, 'ACTIVE')}
                            className="vd-btn vd-btn-secondary"
                            style={{ minHeight: '32px', padding: '0 10px', fontSize: '0.76rem' }}
                          >
                            <Play size={14} strokeWidth={1.75} aria-hidden="true" />
                            <span>Start</span>
                          </button>
                        )}
                        {patrol.status !== 'COMPLETED' && (
                          <button
                            type="button"
                            onClick={() => setStatus(patrol, 'COMPLETED')}
                            className="vd-btn vd-btn-primary"
                            style={{ minHeight: '32px', padding: '0 10px', fontSize: '0.76rem' }}
                          >
                            <Check size={14} strokeWidth={1.75} aria-hidden="true" />
                            <span>Complete</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '24px' }}>
        <section className="vd-surface" style={{ padding: '20px' }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: '0 0 12px' }}>Patrol Calendar</h3>
          {Object.entries(calendar).length === 0 ? (
            <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem', margin: 0 }}>
              No dates scheduled.
            </p>
          ) : (
            Object.entries(calendar).map(([day, items]) => (
              <div key={day} style={{ marginTop: '10px' }}>
                <strong className="vd-mono" style={{ fontSize: '0.82rem' }}>{day}</strong>
                {items.map((item) => (
                  <div key={item.id} style={{ color: 'var(--text-muted)', fontSize: '0.82rem', marginTop: '4px' }}>
                    {item.name} · {item.status}
                  </div>
                ))}
              </div>
            ))
          )}
        </section>

        <section className="vd-surface" style={{ padding: '20px' }}>
          <h3 style={{ fontSize: '0.96rem', fontWeight: 700, margin: '0 0 12px' }}>Patrol History</h3>
          {history.length ? (
            history.map((item) => (
              <div key={item.id} style={{ marginTop: '10px', color: 'var(--text-muted)', fontSize: '0.82rem' }}>
                <strong style={{ color: 'var(--text-main)' }}>{item.name}</strong> · {item.officerName}
                <div className="vd-mono" style={{ fontSize: '0.74rem', marginTop: '2px' }}>
                  Completed: {item.updatedAt.slice(0, 16).replace('T', ' ')}
                </div>
              </div>
            ))
          ) : (
            <p style={{ color: 'var(--text-muted)', fontSize: '0.84rem', margin: 0 }}>
              No completed patrols yet. Mark an active patrol complete to record its log.
            </p>
          )}
        </section>
      </div>
    </div>
  );
};
