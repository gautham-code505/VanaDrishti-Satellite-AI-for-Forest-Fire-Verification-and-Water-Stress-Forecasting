import React, { useEffect, useMemo, useState } from 'react';
import {
  CircleMarker,
  MapContainer,
  Polygon,
  TileLayer,
  Tooltip,
  useMap,
} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Droplets, Flame, Layers, Navigation, Radio, Shield } from 'lucide-react';
import { EmergencyIncident } from '../../types/incident';
import { VerifiedAlert, WaterGridFeature, WaterGridGeoJSON } from '../../types/ml';
import {
  ALERT_LABEL_META,
  formatCiDays,
  formatDaysToDry,
  getWaterStressColor,
  toPercent,
} from '../../utils/mlFormatting';

const MUDUMALAI_CENTER: [number, number] = [11.58, 76.55];
const DEFAULT_ZOOM = 10;

interface MapFocusControllerProps {
  selectedAlert: VerifiedAlert | null;
  highlightedFeature: WaterGridFeature | null;
}

const MapFocusController: React.FC<MapFocusControllerProps> = ({
  selectedAlert,
  highlightedFeature,
}) => {
  const map = useMap();

  useEffect(() => {
    if (highlightedFeature) {
      const ring = highlightedFeature.geometry.coordinates[0] ?? [];
      if (ring.length > 0) {
        const bounds = L.latLngBounds(
          ring.map(([lng, lat]) => [lat, lng] as [number, number])
        );
        map.fitBounds(bounds.pad(1.5), { maxZoom: 13, animate: true });
      }
      return;
    }

    if (selectedAlert) {
      map.flyTo([selectedAlert.lat, selectedAlert.lng], Math.max(map.getZoom(), 11), {
        duration: 0.6,
      });
    }
  }, [highlightedFeature, selectedAlert, map]);

  return null;
};

interface TacticalMapProps {
  incidents: EmergencyIncident[];
  onSelectIncident: (incident: EmergencyIncident) => void;
  selectedIncidentId: string;
  alerts?: VerifiedAlert[];
  selectedAlertId?: string | null;
  onSelectAlert?: (alert: VerifiedAlert) => void;
  waterGrid?: WaterGridGeoJSON | null;
  showWaterLayer?: boolean;
  onToggleWaterLayer?: (next: boolean) => void;
  highlightedCellId?: string | null;
  loading?: boolean;
  error?: string | null;
}

export const TacticalMap: React.FC<TacticalMapProps> = ({
  incidents,
  onSelectIncident,
  selectedIncidentId,
  alerts = [],
  selectedAlertId = null,
  onSelectAlert,
  waterGrid = null,
  showWaterLayer,
  onToggleWaterLayer,
  highlightedCellId = null,
  loading = false,
  error = null,
}) => {
  const [showAlerts, setShowAlerts] = useState<boolean>(true);
  const [internalShowWater, setInternalShowWater] = useState<boolean>(true);
  const [showIncidents, setShowIncidents] = useState<boolean>(false);

  const waterLayerVisible = showWaterLayer ?? internalShowWater;
  const toggleWater = () => {
    if (onToggleWaterLayer) {
      onToggleWaterLayer(!waterLayerVisible);
    } else {
      setInternalShowWater((prev) => !prev);
    }
  };

  const selectedAlert = useMemo(
    () => alerts.find((a) => a.id === selectedAlertId) ?? null,
    [alerts, selectedAlertId]
  );

  const highlightedFeature = useMemo(() => {
    if (!highlightedCellId || !waterGrid) return null;
    return (
      waterGrid.features.find(
        (f) => f.properties.cell_id === highlightedCellId
      ) ?? null
    );
  }, [highlightedCellId, waterGrid]);

  const statusLine = useMemo(() => {
    if (highlightedFeature) {
      const { cell_id, reserve } = highlightedFeature.properties;
      return `CELL ${cell_id} • ${reserve.toUpperCase()}`;
    }
    if (highlightedCellId) {
      return `CELL ${highlightedCellId}`;
    }
    if (selectedAlert) {
      return `${selectedAlert.lat.toFixed(4)}° N, ${selectedAlert.lng.toFixed(4)}° E • ${selectedAlert.reserve.toUpperCase()}`;
    }
    return '11.5800° N, 76.5500° E • MUDUMALAI, WESTERN GHATS';
  }, [highlightedFeature, highlightedCellId, selectedAlert]);

  return (
    <div
      className="glass-panel"
      style={{
        height: '100%',
        minHeight: '480px',
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '14px',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Map Control Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '10px',
          zIndex: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Navigation size={18} color="var(--emerald-primary)" aria-hidden="true" />
          <h3 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-main)' }}>
            Western Ghats GIS • Mudumalai &amp; Sathyamangalam
          </h3>
        </div>

        {/* Map Layer Toggles */}
        <div
          role="group"
          aria-label="Map data layers"
          style={{
            display: 'flex',
            gap: '4px',
            background: 'rgba(0, 0, 0, 0.4)',
            padding: '4px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border-glass)',
            flexWrap: 'wrap',
          }}
        >
          <button
            type="button"
            aria-pressed={showAlerts}
            onClick={() => setShowAlerts((v) => !v)}
            style={{
              background: showAlerts ? 'var(--rose-danger)' : 'transparent',
              color: showAlerts ? '#fff' : 'var(--text-muted)',
              border: 'none',
              padding: '5px 10px',
              minHeight: '28px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 600,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <Flame size={13} aria-hidden="true" /> Fire Alerts ({alerts.length})
          </button>

          <button
            type="button"
            aria-pressed={waterLayerVisible}
            onClick={toggleWater}
            style={{
              background: waterLayerVisible ? 'var(--amber-warning)' : 'transparent',
              color: waterLayerVisible ? '#090d16' : 'var(--text-muted)',
              border: 'none',
              padding: '5px 10px',
              minHeight: '28px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <Droplets size={13} aria-hidden="true" /> Water Stress (1 km)
          </button>

          <button
            type="button"
            aria-pressed={showIncidents}
            onClick={() => setShowIncidents((v) => !v)}
            style={{
              background: showIncidents ? 'var(--cyan-ai)' : 'transparent',
              color: showIncidents ? '#090d16' : 'var(--text-muted)',
              border: 'none',
              padding: '5px 10px',
              minHeight: '28px',
              borderRadius: '4px',
              fontSize: '0.75rem',
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: '5px',
            }}
          >
            <Shield size={13} aria-hidden="true" /> Active Incidents
          </button>
        </div>
      </div>

      {/* Leaflet Map Surface */}
      <div
        style={{
          flex: 1,
          minHeight: '380px',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        {loading && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              zIndex: 500,
              background: 'rgba(9, 13, 22, 0.72)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '10px',
              color: 'var(--text-main)',
            }}
          >
            <progress aria-label="Loading map layers" />
            <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Loading Western Ghats alerts &amp; 1 km water grid...
            </span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            style={{
              position: 'absolute',
              top: '12px',
              left: '12px',
              right: '12px',
              zIndex: 500,
              padding: '10px 14px',
              borderRadius: 'var(--radius-sm)',
              background: 'rgba(127, 29, 29, 0.92)',
              border: '1px solid var(--rose-danger)',
              color: '#fff',
              fontSize: '0.8rem',
            }}
          >
            {error}
          </div>
        )}

        <MapContainer
          center={MUDUMALAI_CENTER}
          zoom={DEFAULT_ZOOM}
          style={{ width: '100%', height: '100%', minHeight: '380px' }}
          scrollWheelZoom
        >
          <TileLayer
            attribution="&copy; OpenStreetMap contributors"
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          <MapFocusController
            selectedAlert={selectedAlert}
            highlightedFeature={highlightedFeature}
          />

          {/* 1 km Water-Stress Polygons (never draw points for water) */}
          {waterLayerVisible &&
            waterGrid?.features.map((feature) => {
              const props = feature.properties;
              const ring = feature.geometry.coordinates[0] ?? [];
              const positions = ring.map(
                ([lng, lat]) => [lat, lng] as [number, number]
              );
              const isHighlighted = props.cell_id === highlightedCellId;
              const fillColor = getWaterStressColor(props.stress_0_1);

              return (
                <Polygon
                  key={props.cell_id}
                  positions={positions}
                  pathOptions={{
                    color: isHighlighted ? '#ffffff' : fillColor,
                    weight: isHighlighted ? 3 : 1,
                    opacity: isHighlighted ? 1 : 0.75,
                    fillColor,
                    fillOpacity: isHighlighted ? 0.68 : 0.38,
                  }}
                >
                  <Tooltip sticky className="vd-map-tooltip">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '3px' }}>
                      <strong style={{ fontFamily: 'var(--font-mono)', color: '#fff' }}>
                        {props.cell_id} • {props.reserve}
                      </strong>
                      <span>
                        Days to dry: <strong>{formatDaysToDry(props.days_to_dry)}</strong>
                      </span>
                      <span>
                        90% CI: <strong>{formatCiDays(props.ci_days)}</strong>
                      </span>
                      <span>
                        Stress: <strong>{Math.round(props.stress_0_1 * 100)}%</strong> ({props.week})
                      </span>
                    </div>
                  </Tooltip>
                </Polygon>
              );
            })}

          {/* Verified Fire Alert Pins */}
          {showAlerts &&
            alerts.map((alert) => {
              const meta = ALERT_LABEL_META[alert.label];
              const isSelected = alert.id === selectedAlertId;
              return (
                <CircleMarker
                  key={alert.id}
                  center={[alert.lat, alert.lng]}
                  radius={isSelected ? 10 : 7}
                  pathOptions={{
                    color: isSelected ? '#ffffff' : meta.color,
                    weight: isSelected ? 3 : 2,
                    fillColor: meta.color,
                    fillOpacity: 0.9,
                  }}
                  eventHandlers={{
                    click: () => onSelectAlert?.(alert),
                  }}
                >
                  <Tooltip direction="top" offset={[0, -6]} className="vd-map-tooltip">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <strong style={{ fontFamily: 'var(--font-mono)' }}>{alert.id}</strong>
                      <span>
                        {alert.reserve} • {meta.text.replace('_', ' ')} ({toPercent(alert.p_fire)}%)
                      </span>
                    </div>
                  </Tooltip>
                </CircleMarker>
              );
            })}

          {/* Active FIOS Incident Markers (when toggled on) */}
          {showIncidents &&
            incidents.map((inc) => {
              const isSelected = inc.id === selectedIncidentId;
              return (
                <CircleMarker
                  key={inc.id}
                  center={[inc.location.lat, inc.location.lng]}
                  radius={isSelected ? 11 : 8}
                  pathOptions={{
                    color: '#06b6d4',
                    weight: isSelected ? 3 : 2,
                    fillColor: '#06b6d4',
                    fillOpacity: 0.45,
                  }}
                  eventHandlers={{
                    click: () => onSelectIncident(inc),
                  }}
                >
                  <Tooltip direction="top" offset={[0, -6]} className="vd-map-tooltip">
                    <div>
                      <strong>{inc.codeName}</strong>
                      <div>{inc.location.sector}</div>
                    </div>
                  </Tooltip>
                </CircleMarker>
              );
            })}
        </MapContainer>

        {/* Legend & Western Ghats Coordinates Overlay */}
        <div
          style={{
            position: 'absolute',
            bottom: '12px',
            left: '12px',
            zIndex: 450,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: '10px',
            fontSize: '0.7rem',
            fontFamily: 'var(--font-mono)',
            color: 'var(--emerald-primary)',
            background: 'rgba(9, 13, 22, 0.88)',
            padding: '6px 10px',
            borderRadius: '6px',
            border: '1px solid rgba(16, 185, 129, 0.35)',
            pointerEvents: 'none',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <Radio size={12} color="var(--emerald-primary)" aria-hidden="true" />
            {statusLine}
          </span>
          <span style={{ color: 'var(--text-dim)' }}>|</span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', color: '#ef4444', whiteSpace: 'nowrap' }}>
            <Layers size={11} aria-hidden="true" /> Verified
          </span>
          <span style={{ color: '#f59e0b', whiteSpace: 'nowrap' }}>Uncertain</span>
          <span style={{ color: '#94a3b8', whiteSpace: 'nowrap' }}>Likely False</span>
        </div>
      </div>
    </div>
  );
};
