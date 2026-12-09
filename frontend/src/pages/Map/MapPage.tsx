import React, { useEffect, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { StatusDot } from '../../components/ui/StatusDot';
import { TacticalMap } from '../../components/maps/TacticalMap';
import { AlertWhyPanel } from '../../components/alerts/AlertWhyPanel';
import { VerifiedAlertsList } from '../../components/alerts/VerifiedAlertsList';
import { fetchIncidents } from '../../services/incidentService';
import { EmergencyIncident } from '../../types/incident';
import { VerifiedAlert } from '../../types/ml';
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
  const [incidents, setIncidents] = useState<EmergencyIncident[]>([]);
  const [selectedIncident, setSelectedIncident] = useState<EmergencyIncident | null>(null);
  const [selectedAlert, setSelectedAlert] = useState<VerifiedAlert | null>(null);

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
    <div className="vd-page">
      <PageHeader
        title="Tactical Reserve Map"
        subtitle={`Satellite fire alerts (${mlData.alertYear === 'all' ? '2019–2025' : `${mlData.alertYear} season`}), active incidents, and 1 km water stress forecast${mlData.waterWeek ? ` (${mlData.waterWeek})` : ''}.`}
        actions={
          mlData.hasMockData || mlData.hasMissingData ? (
            <StatusDot
              label={mlData.hasMissingData ? 'ML output missing' : 'Showing demo data'}
              tone={mlData.hasMissingData ? 'fire' : 'warning'}
            />
          ) : undefined
        }
      />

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
          alerts={mlData.alerts}
          selectedAlertId={selectedAlert?.id ?? null}
          onSelectAlert={setSelectedAlert}
          waterGrid={mlData.waterGrid}
          waterWeek={mlData.waterWeek}
          showWaterLayer={showWaterLayer}
          onToggleWaterLayer={onToggleWaterLayer}
          highlightedCellId={highlightedCellId}
          alertYear={mlData.alertYear}
          onChangeAlertYear={mlData.setAlertYear}
          alertsLoading={mlData.alertsLoading}
          alertsError={mlData.alertsError}
          waterLoading={mlData.waterLoading}
          waterError={mlData.waterError}
          onRetryAlerts={mlData.reloadAlerts}
          onRetryWater={mlData.reloadWater}
        />

        <AlertWhyPanel
          alert={selectedAlert}
          onClose={selectedAlert ? () => setSelectedAlert(null) : undefined}
        />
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
