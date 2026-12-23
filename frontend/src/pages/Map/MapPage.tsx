import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { History, MapPin, Play, Square, X } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';
import { TacticalMap } from '../../components/maps/TacticalMap';
import { AlertWhyPanel } from '../../components/alerts/AlertWhyPanel';
import { SatelliteAlertsSummaryCard } from '../../components/alerts/SatelliteAlertsSummaryCard';
import { VerifiedAlertsList } from '../../components/alerts/VerifiedAlertsList';
import { EventDetailDrawer } from '../../components/inbox/EventDetailDrawer';
import { fetchIncidents } from '../../services/incidentService';
import { fetchEvents } from '../../services/eventsService';
import { loadVerifiedAlerts } from '../../services/mlData';
import type { InboxEvent } from '../../types/events';
import { EmergencyIncident } from '../../types/incident';
import { AlertLabel, VerifiedAlert } from '../../types/ml';
import { MlDataState } from '../../hooks/useMlData';

interface MapPageProps {
  mlData: MlDataState;
  incidentsVersion?: number;
  showWaterLayer: boolean;
  onToggleWaterLayer: () => void;
  highlightedCellId?: string | null;
  onClearHighlightedCell?: () => void;
  externalSelectedAlert?: VerifiedAlert | null;
}

export const MapPage: React.FC<MapPageProps> = ({
  mlData,
  incidentsVersion = 0,
  showWaterLayer,
  onToggleWaterLayer,
  highlightedCellId = null,
  onClearHighlightedCell,
  externalSelectedAlert = null,
}) => {
  const { user, role } = useAuth();
  const [incidents, setIncidents] = useState<EmergencyIncident[]>([]);
  const [selectedIncident, setSelectedIncident] = useState<EmergencyIncident | null>(null);
  const [selectedAlert, setSelectedAlert] = useState<VerifiedAlert | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [fireEvents, setFireEvents] = useState<InboxEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState<boolean>(true);
  const [eventsError, setEventsError] = useState<string | null>(null);

  const [replayLoading, setReplayLoading] = useState<boolean>(false);
  const [replayError, setReplayError] = useState<string | null>(null);
  const [replayDate, setReplayDate] = useState<string | null>(null);
  const [replayAlerts, setReplayAlerts] = useState<VerifiedAlert[]>([]);
  const [replayCount, setReplayCount] = useState<number>(0);

  const isReplaying = replayDate !== null;

  const stopReplay = useCallback(() => {
    setReplayDate(null);
    setReplayAlerts([]);
    setReplayCount(0);
    setReplayError(null);
    setSelectedAlert(null);
  }, []);

  const startReplay = useCallback(async () => {
    setReplayLoading(true);
    setReplayError(null);
    try {
      const alerts = await loadVerifiedAlerts({ from: '2025-01-01', to: '2025-05-31' });
      if (alerts.length === 0) {
        setReplayError('No fire alerts found between 2025-01-01 and 2025-05-31.');
        return;
      }
      const byDate = new Map<string, VerifiedAlert[]>();
      for (const alert of alerts) {
        const list = byDate.get(alert.date);
        if (list) {
          list.push(alert);
        } else {
          byDate.set(alert.date, [alert]);
        }
      }
      let bestDate = '';
      let bestList: VerifiedAlert[] = [];
      for (const [date, list] of byDate.entries()) {
        if (list.length > bestList.length || (list.length === bestList.length && date > bestDate)) {
          bestDate = date;
          bestList = list;
        }
      }
      setReplayDate(bestDate);
      setReplayAlerts(bestList);
      setReplayCount(1);
      setSelectedEventId(null);
      setSelectedAlert(bestList[0] ?? null);
    } catch (err: unknown) {
      setReplayError(err instanceof Error ? err.message : 'Unable to load replay alerts.');
    } finally {
      setReplayLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!replayDate || replayAlerts.length === 0) return;
    if (replayCount >= replayAlerts.length) return;
    const timer = window.setInterval(() => {
      setReplayCount((prev) => {
        if (prev >= replayAlerts.length) return prev;
        const next = prev + 1;
        setSelectedAlert(replayAlerts[next - 1] ?? null);
        return next;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [replayDate, replayAlerts, replayCount]);

  const visibleReplayAlerts = useMemo(
    () => (isReplaying ? replayAlerts.slice(0, replayCount) : []),
    [isReplaying, replayAlerts, replayCount]
  );

  const replayBoundsPoints = useMemo<[number, number][]>(
    () => replayAlerts.map((a) => [a.lat, a.lng]),
    [replayAlerts]
  );

  const seasonSince = useMemo(() => {
    const yr = mlData.alertYear === 'all' ? '2019' : String(mlData.alertYear);
    return `${yr}-01-01`;
  }, [mlData.alertYear]);

  const loadFireEvents = useCallback(() => {
    setEventsLoading(true);
    setEventsError(null);
    fetchEvents({ family: 'FIRE', since: seasonSince, limit: 500 })
      .then((res) => setFireEvents(res.items))
      .catch((err: unknown) => {
        setEventsError(err instanceof Error ? err.message : 'Unable to load fire events.');
      })
      .finally(() => setEventsLoading(false));
  }, [seasonSince]);

  useEffect(() => {
    loadFireEvents();
  }, [loadFireEvents]);

  const eventAlerts: VerifiedAlert[] = useMemo(
    () =>
      fireEvents.map((ev) => ({
        id: ev.id,
        lat: ev.lat,
        lng: ev.lng,
        reserve: ev.reserve as VerifiedAlert['reserve'],
        date: ev.observedAt,
        p_fire: ev.confidence ?? 0.5,
        ci_low: ev.confidenceLow ?? ev.confidence ?? 0.5,
        ci_high: ev.confidenceHigh ?? ev.confidence ?? 0.5,
        label: (ev.label as AlertLabel) || 'uncertain',
        source: ev.sourceId,
        top_reasons: Array.isArray(ev.details?.reasons)
          ? (ev.details.reasons as string[])
          : [],
      })),
    [fireEvents]
  );

  useEffect(() => {
    let cancelled = false;
    fetchIncidents()
      .then((data) => {
        if (cancelled) return;
        setIncidents(data);
        setSelectedIncident((prev) => {
          if (prev && data.some((d) => d.id === prev.id)) {
            return data.find((d) => d.id === prev.id) ?? data[0] ?? null;
          }
          return data[0] ?? null;
        });
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [incidentsVersion]);

  useEffect(() => {
    if (externalSelectedAlert) {
      setSelectedAlert(externalSelectedAlert);
    }
  }, [externalSelectedAlert]);

  return (
    <div className="vd-page" style={isReplaying ? { gap: '12px' } : undefined}>
      <PageHeader
        title="Tactical Reserve Map"
        subtitle={`Satellite fire alerts (${mlData.alertYear === 'all' ? '2019–2025' : `${mlData.alertYear} season`}), active incidents, and 1 km water stress forecast${mlData.waterWeek ? ` (${mlData.waterWeek})` : ''}.`}
        actions={
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            {(mlData.hasMockData || mlData.hasMissingData) && (
              <StatusDot
                label={mlData.hasMissingData ? 'ML output missing' : 'Showing demo data'}
                tone={mlData.hasMissingData ? 'fire' : 'warning'}
              />
            )}
            <button
              type="button"
              onClick={startReplay}
              disabled={replayLoading || isReplaying}
              className="vd-btn vd-btn-secondary"
              style={{ minHeight: '36px' }}
            >
              <Play size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>{replayLoading ? 'Loading replay…' : 'Replay a past fire day'}</span>
            </button>
          </div>
        }
      />

      {role === 'ANALYST' && !isReplaying && (
        <SatelliteAlertsSummaryCard reserve={user?.reserve} hasMockData={mlData.hasMockData} />
      )}

      {replayError && (
        <div
          role="alert"
          className="vd-surface"
          style={{
            padding: '10px 14px',
            borderColor: 'var(--fire-alert)',
            background: 'var(--fire-tint)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <span style={{ fontSize: '0.84rem', color: 'var(--text-main)' }}>{replayError}</span>
          <button
            type="button"
            onClick={() => setReplayError(null)}
            className="vd-btn vd-btn-secondary"
            style={{ minHeight: '30px', padding: '0 10px', fontSize: '0.78rem' }}
          >
            <X size={14} strokeWidth={1.75} aria-hidden="true" />
            <span>Dismiss</span>
          </button>
        </div>
      )}

      {isReplaying && replayDate && (
        <div
          role="status"
          aria-live="polite"
          className="vd-surface"
          style={{
            padding: '10px 14px',
            borderColor: 'var(--amber-warn)',
            background: 'var(--amber-tint)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '12px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <History size={16} strokeWidth={1.75} color="var(--amber-warn)" aria-hidden="true" />
            <strong style={{ fontSize: '0.88rem', color: 'var(--text-main)' }}>
              Replay of {replayDate}, not live
            </strong>
            <span className="vd-mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Showing {visibleReplayAlerts.length} of {replayAlerts.length} alerts
            </span>
          </div>
          <button
            type="button"
            onClick={stopReplay}
            className="vd-btn vd-btn-destructive"
            style={{ minHeight: '32px', padding: '0 12px', fontSize: '0.8rem' }}
          >
            <Square size={13} strokeWidth={1.75} aria-hidden="true" />
            <span>Stop</span>
          </button>
        </div>
      )}

      {highlightedCellId && (
        <div
          className="vd-surface"
          style={{
            padding: '10px 14px',
            borderColor: 'var(--cyan-ai)',
            background: 'var(--cyan-tint)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem' }}>
            <MapPin size={16} strokeWidth={1.75} color="var(--cyan-ai)" aria-hidden="true" />
            Highlighting 1 km water cell <strong className="vd-mono">{highlightedCellId}</strong>
          </span>
          {onClearHighlightedCell && (
            <button
              type="button"
              onClick={onClearHighlightedCell}
              className="vd-btn vd-btn-secondary"
              style={{ minHeight: '30px', padding: '0 10px', fontSize: '0.78rem' }}
            >
              <X size={14} strokeWidth={1.75} aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>
      )}

      <div className="command-workspace-grid">
        <TacticalMap
          incidents={incidents}
          onSelectIncident={setSelectedIncident}
          selectedIncidentId={selectedIncident?.id ?? ''}
          alerts={isReplaying ? visibleReplayAlerts : eventAlerts}
          selectedAlertId={isReplaying ? (selectedAlert?.id ?? null) : selectedEventId}
          onSelectAlert={(alert) => {
            if (isReplaying) {
              setSelectedAlert(alert);
              setSelectedEventId(null);
            } else {
              setSelectedEventId(alert.id);
              setSelectedAlert(null);
            }
          }}
          waterGrid={mlData.waterGrid}
          waterWeek={mlData.waterWeek}
          showWaterLayer={showWaterLayer}
          onToggleWaterLayer={onToggleWaterLayer}
          highlightedCellId={highlightedCellId}
          alertYear={mlData.alertYear}
          onChangeAlertYear={mlData.setAlertYear}
          alertsLoading={eventsLoading}
          alertsError={eventsError}
          waterLoading={mlData.waterLoading}
          waterError={mlData.waterError}
          onRetryAlerts={loadFireEvents}
          onRetryWater={mlData.reloadWater}
          isReplaying={isReplaying}
          replayKey={replayDate}
          replayBoundsPoints={replayBoundsPoints}
        />

        {selectedEventId ? (
          <EventDetailDrawer
            eventId={selectedEventId}
            onClose={() => setSelectedEventId(null)}
            onEventUpdated={loadFireEvents}
          />
        ) : (
          <AlertWhyPanel
            alert={selectedAlert}
            onClose={selectedAlert ? () => setSelectedAlert(null) : undefined}
          />
        )}
      </div>

      <VerifiedAlertsList
        alerts={mlData.alerts}
        selectedAlertId={selectedAlert?.id ?? null}
        onSelectAlert={setSelectedAlert}
        alertYear={mlData.alertYear}
        onChangeYear={mlData.setAlertYear}
        alertLabel={mlData.alertLabel}
        onChangeLabel={mlData.setAlertLabel}
        loading={mlData.alertsLoading}
        error={mlData.alertsError}
        onRetry={mlData.reloadAlerts}
      />
    </div>
  );
};
