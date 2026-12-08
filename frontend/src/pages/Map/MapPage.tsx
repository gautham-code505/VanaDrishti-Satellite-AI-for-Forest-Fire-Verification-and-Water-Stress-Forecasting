import React, { useEffect, useState } from 'react';
import { MapPin, X } from 'lucide-react';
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      <div
        className="glass-panel"
        style={{
          padding: '16px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        <div>
          <h2 style={{ fontSize: '1.2rem', fontWeight: 800, margin: 0 }}>
            Tactical Reserve Map
          </h2>
          <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)', margin: '2px 0 0 0' }}>
            Satellite fire alerts ({mlData.alertYear} season), active incidents, and 1 km water stress forecast
            {mlData.waterWeek ? ` (${mlData.waterWeek})` : ''}
          </p>
        </div>

        {(mlData.hasMockData || mlData.hasMissingData) && (
          <span className="badge badge-warning">
            {mlData.hasMissingData ? 'ML output missing' : 'Showing demo data'}
          </span>
        )}
      </div>

      {highlightedCellId && (
        <div
          className="glass-panel"
          style={{
            padding: '10px 14px',
            borderColor: 'var(--cyan-ai)',
            background: 'var(--cyan-glow)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '12px',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '0.84rem' }}>
            <MapPin size={16} color="var(--cyan-ai)" aria-hidden="true" />
            Highlighting 1 km water cell <strong style={{ fontFamily: 'var(--font-mono)' }}>{highlightedCellId}</strong>
          </span>
          {onClearHighlightedCell && (
            <button
              type="button"
              onClick={onClearHighlightedCell}
              style={{
                padding: '4px 10px',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border-glass)',
                background: 'var(--bg-surface)',
                color: 'var(--text-main)',
                fontSize: '0.75rem',
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '4px',
              }}
            >
              <X size={13} /> Clear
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
