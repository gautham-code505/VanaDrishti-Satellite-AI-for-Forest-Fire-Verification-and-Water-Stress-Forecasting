import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Droplets,
  Flame,
  Play,
  Route,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { MlDataState } from '../../hooks/useMlData';
import { createFieldReport } from '../../services/fieldService';
import { listPatrols, updatePatrol } from '../../services/patrolService';
import { FireVerdict, WaterVerdict } from '../../types/auth';
import { Patrol } from '../../types/patrol';
import { formatDaysToDry, toPercent } from '../../utils/mlFormatting';

interface MyBeatTodayPageProps {
  mlData: MlDataState;
}

export const MyBeatTodayPage: React.FC<MyBeatTodayPageProps> = ({ mlData }) => {
  const { user } = useAuth();
  const [patrols, setPatrols] = useState<Patrol[]>([]);
  const [patrolsLoading, setPatrolsLoading] = useState<boolean>(true);
  const [patrolError, setPatrolError] = useState<string | null>(null);
  const [updatingPatrolId, setUpdatingPatrolId] = useState<string | null>(null);

  const [alertStatus, setAlertStatus] = useState<Record<string, string>>({});
  const [alertSubmitError, setAlertSubmitError] = useState<string | null>(null);

  const [selectedCellId, setSelectedCellId] = useState<string>('');
  const [waterNote, setWaterNote] = useState<string>('');
  const [waterSubmitting, setWaterSubmitting] = useState<boolean>(false);
  const [waterSuccess, setWaterSuccess] = useState<string | null>(null);
  const [waterError, setWaterError] = useState<string | null>(null);

  const loadMyPatrols = () => {
    setPatrolsLoading(true);
    setPatrolError(null);
    listPatrols()
      .then((list) => {
        setPatrols(list);
        setPatrolsLoading(false);
      })
      .catch((err: unknown) => {
        setPatrolError(err instanceof Error ? err.message : 'Unable to load patrols.');
        setPatrolsLoading(false);
      });
  };

  useEffect(() => {
    loadMyPatrols();
  }, [user?.id]);

  const nearbyAlerts = useMemo(() => {
    const reserveFiltered = user?.reserve
      ? mlData.seasonAlerts.filter((a) => a.reserve === user.reserve)
      : mlData.seasonAlerts;
    return reserveFiltered.slice(0, 8);
  }, [mlData.seasonAlerts, user?.reserve]);

  const waterCells = useMemo(() => {
    if (!mlData.waterGrid) return [];
    return mlData.waterGrid.features
      .filter((f) => !user?.reserve || f.properties.reserve === user.reserve)
      .map((f) => f.properties)
      .slice(0, 60);
  }, [mlData.waterGrid, user?.reserve]);

  useEffect(() => {
    if (!selectedCellId && waterCells.length > 0) {
      setSelectedCellId(waterCells[0].cell_id);
    }
  }, [waterCells, selectedCellId]);

  const handlePatrolStatus = async (patrolId: string, status: 'ACTIVE' | 'COMPLETED') => {
    setUpdatingPatrolId(patrolId);
    setPatrolError(null);
    try {
      const updated = await updatePatrol(patrolId, { status });
      setPatrols((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    } catch (err) {
      setPatrolError(err instanceof Error ? err.message : 'Unable to update patrol status.');
    } finally {
      setUpdatingPatrolId(null);
    }
  };

  const handleFireVerdict = async (alertId: string, verdict: FireVerdict) => {
    setAlertSubmitError(null);
    try {
      await createFieldReport({
        kind: 'FIRE',
        alertId,
        verdict,
        note: '',
      });
      setAlertStatus((prev) => ({ ...prev, [alertId]: verdict }));
    } catch (err) {
      setAlertSubmitError(err instanceof Error ? err.message : 'Unable to submit fire report.');
    }
  };

  const handleWaterVerdict = async (verdict: WaterVerdict) => {
    if (!selectedCellId) return;
    setWaterSubmitting(true);
    setWaterError(null);
    setWaterSuccess(null);
    try {
      await createFieldReport({
        kind: 'WATER',
        cellId: selectedCellId,
        verdict,
        note: waterNote.trim(),
      });
      setWaterSuccess(`Reported ${selectedCellId} as ${verdict}`);
      setWaterNote('');
    } catch (err) {
      setWaterError(err instanceof Error ? err.message : 'Unable to submit water check.');
    } finally {
      setWaterSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: '640px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* Beat Banner */}
      <div className="glass-panel" style={{ padding: '18px', borderLeft: '4px solid var(--emerald-primary)' }}>
        <h2 style={{ fontSize: '1.2rem', fontWeight: 800, margin: 0 }}>
          My Beat Today
        </h2>
        <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', margin: '4px 0 0' }}>
          {user?.reserve ?? 'Reserve'} · {user?.rangeName ?? 'Range'} · {user?.beatId ?? 'Assigned Beat'}
        </p>
      </div>

      {/* Section 1: My Patrols */}
      <section className="glass-panel" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Route size={19} color="var(--emerald-primary)" />
          <h3 style={{ fontSize: '1.02rem', fontWeight: 800, margin: 0 }}>My Patrols</h3>
        </div>

        {patrolError && (
          <div role="alert" style={{ padding: '10px', borderRadius: 'var(--radius-sm)', background: 'var(--rose-glow)', border: '1px solid var(--rose-danger)', fontSize: '0.84rem' }}>
            {patrolError}
          </div>
        )}

        {patrolsLoading ? (
          <progress aria-label="Loading my patrols" />
        ) : patrols.length === 0 ? (
          <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', margin: 0 }}>
            No patrols assigned to your beat today.
          </p>
        ) : (
          patrols.map((patrol) => (
            <div
              key={patrol.id}
              style={{
                padding: '14px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-glass)',
                background: 'var(--bg-surface)',
                display: 'flex',
                flexDirection: 'column',
                gap: '10px',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.96rem' }}>{patrol.name}</strong>
                <span className={patrol.status === 'COMPLETED' ? 'badge badge-safe' : patrol.status === 'ACTIVE' ? 'badge badge-ai' : 'badge badge-warning'}>
                  {patrol.status}
                </span>
              </div>
              {patrol.notes && (
                <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', margin: 0 }}>{patrol.notes}</p>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                <button
                  type="button"
                  disabled={patrol.status === 'ACTIVE' || updatingPatrolId === patrol.id}
                  onClick={() => handlePatrolStatus(patrol.id, 'ACTIVE')}
                  style={{
                    minHeight: '46px',
                    borderRadius: 'var(--radius-sm)',
                    border: 'none',
                    background: patrol.status === 'ACTIVE' ? 'var(--bg-subtle)' : 'var(--emerald-primary)',
                    color: patrol.status === 'ACTIVE' ? 'var(--text-dim)' : '#FFFFFF',
                    fontWeight: 800,
                    fontSize: '0.9rem',
                    cursor: patrol.status === 'ACTIVE' ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <Play size={16} /> Start
                </button>
                <button
                  type="button"
                  disabled={patrol.status === 'COMPLETED' || updatingPatrolId === patrol.id}
                  onClick={() => handlePatrolStatus(patrol.id, 'COMPLETED')}
                  style={{
                    minHeight: '46px',
                    borderRadius: 'var(--radius-sm)',
                    border: '2px solid var(--emerald-primary)',
                    background: 'var(--bg-surface)',
                    color: 'var(--emerald-primary)',
                    fontWeight: 800,
                    fontSize: '0.9rem',
                    cursor: patrol.status === 'COMPLETED' ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '6px',
                  }}
                >
                  <CheckCircle2 size={16} /> Done
                </button>
              </div>
            </div>
          ))
        )}
      </section>

      {/* Section 2: Nearby Fire Alerts */}
      <section className="glass-panel" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Flame size={19} color="var(--rose-danger)" />
          <h3 style={{ fontSize: '1.02rem', fontWeight: 800, margin: 0 }}>
            Nearby Alerts ({user?.reserve ?? 'Reserve'})
          </h3>
        </div>

        {alertSubmitError && (
          <div role="alert" style={{ padding: '10px', borderRadius: 'var(--radius-sm)', background: 'var(--rose-glow)', border: '1px solid var(--rose-danger)', fontSize: '0.84rem' }}>
            {alertSubmitError}
          </div>
        )}

        {mlData.alertsLoading ? (
          <progress aria-label="Loading nearby alerts" />
        ) : nearbyAlerts.length === 0 ? (
          <p style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>No alerts in your reserve for this season.</p>
        ) : (
          nearbyAlerts.map((alert) => {
            const submitted = alertStatus[alert.id];
            return (
              <div
                key={alert.id}
                style={{
                  padding: '14px',
                  borderRadius: 'var(--radius-sm)',
                  border: '1px solid var(--border-glass)',
                  background: 'var(--bg-surface)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '10px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                  <strong style={{ fontFamily: 'var(--font-mono)', fontSize: '0.86rem' }}>{alert.id}</strong>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--rose-danger)' }}>
                    {alert.date} · {toPercent(alert.p_fire)}%
                  </span>
                </div>

                {submitted ? (
                  <div className="badge badge-safe" style={{ alignSelf: 'flex-start' }}>
                    Logged: {submitted}
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
                    <button
                      type="button"
                      onClick={() => handleFireVerdict(alert.id, 'FIRE')}
                      style={{
                        minHeight: '48px',
                        borderRadius: 'var(--radius-sm)',
                        border: 'none',
                        background: '#E4572E',
                        color: '#FFFFFF',
                        fontWeight: 800,
                        fontSize: '0.86rem',
                        cursor: 'pointer',
                      }}
                    >
                      🔥 Fire
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFireVerdict(alert.id, 'NO_FIRE')}
                      style={{
                        minHeight: '48px',
                        borderRadius: 'var(--radius-sm)',
                        border: 'none',
                        background: '#1F4D3A',
                        color: '#FFFFFF',
                        fontWeight: 800,
                        fontSize: '0.86rem',
                        cursor: 'pointer',
                      }}
                    >
                      ✅ No fire
                    </button>
                    <button
                      type="button"
                      onClick={() => handleFireVerdict(alert.id, 'CANNOT_REACH')}
                      style={{
                        minHeight: '48px',
                        borderRadius: 'var(--radius-sm)',
                        border: '1px solid var(--border-glass)',
                        background: 'var(--bg-subtle)',
                        color: 'var(--text-main)',
                        fontWeight: 800,
                        fontSize: '0.82rem',
                        cursor: 'pointer',
                      }}
                    >
                      ⛔ Can&apos;t reach
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </section>

      {/* Section 3: Report Water (1 km cell only) */}
      <section className="glass-panel" style={{ padding: '18px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Droplets size={19} color="var(--cyan-ai)" />
          <h3 style={{ fontSize: '1.02rem', fontWeight: 800, margin: 0 }}>Report Water</h3>
        </div>

        <div
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--cyan-glow)',
            border: '1px solid var(--cyan-ai)',
            fontSize: '0.8rem',
            fontWeight: 700,
            color: 'var(--cyan-ai)',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <AlertTriangle size={15} aria-hidden="true" />
          <span>Never type exact water locations, 1 km cells only.</span>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label htmlFor="beat-water-cell" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
            1 km Cell ID
          </label>
          <select
            id="beat-water-cell"
            className="vd-select"
            style={{ minHeight: '44px' }}
            value={selectedCellId}
            onChange={(e) => setSelectedCellId(e.target.value)}
          >
            {waterCells.map((cell) => (
              <option key={cell.cell_id} value={cell.cell_id}>
                {cell.cell_id} ({formatDaysToDry(cell.days_to_dry)})
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
          <label htmlFor="beat-water-note" style={{ fontSize: '0.8rem', fontWeight: 700 }}>
            Field Note (optional, no GPS coordinates)
          </label>
          <input
            id="beat-water-note"
            value={waterNote}
            onChange={(e) => setWaterNote(e.target.value)}
            maxLength={500}
            placeholder="Condition of waterhole in this 1 km cell..."
            style={{ minHeight: '44px' }}
          />
        </div>

        {waterError && (
          <div role="alert" style={{ padding: '10px', borderRadius: 'var(--radius-sm)', background: 'var(--rose-glow)', border: '1px solid var(--rose-danger)', fontSize: '0.84rem' }}>
            {waterError}
          </div>
        )}

        {waterSuccess && (
          <div role="status" style={{ padding: '10px', borderRadius: 'var(--radius-sm)', background: 'var(--emerald-glow)', border: '1px solid var(--emerald-primary)', fontSize: '0.84rem', fontWeight: 700, color: 'var(--emerald-primary)' }}>
            {waterSuccess}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px' }}>
          <button
            type="button"
            disabled={waterSubmitting || !selectedCellId}
            onClick={() => handleWaterVerdict('OK')}
            style={{
              minHeight: '48px',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              background: '#2B7BB9',
              color: '#FFFFFF',
              fontWeight: 800,
              fontSize: '0.9rem',
              cursor: 'pointer',
            }}
          >
            OK
          </button>
          <button
            type="button"
            disabled={waterSubmitting || !selectedCellId}
            onClick={() => handleWaterVerdict('LOW')}
            style={{
              minHeight: '48px',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              background: '#B86B11',
              color: '#FFFFFF',
              fontWeight: 800,
              fontSize: '0.9rem',
              cursor: 'pointer',
            }}
          >
            Low
          </button>
          <button
            type="button"
            disabled={waterSubmitting || !selectedCellId}
            onClick={() => handleWaterVerdict('DRY')}
            style={{
              minHeight: '48px',
              borderRadius: 'var(--radius-sm)',
              border: 'none',
              background: '#E4572E',
              color: '#FFFFFF',
              fontWeight: 800,
              fontSize: '0.9rem',
              cursor: 'pointer',
            }}
          >
            Dry
          </button>
        </div>
      </section>
    </div>
  );
};
