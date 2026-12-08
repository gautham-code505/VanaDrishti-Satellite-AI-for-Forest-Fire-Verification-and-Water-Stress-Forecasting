import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CircleMarker,
  MapContainer,
  TileLayer,
  Tooltip,
  useMap,
} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import 'leaflet.markercluster';
import {
  AlertTriangle,
  Droplets,
  Flame,
  Layers,
  Navigation,
  Radio,
  RefreshCw,
  Shield,
} from 'lucide-react';
import { EmergencyIncident } from '../../types/incident';
import {
  AlertLabel,
  VerifiedAlert,
  WaterCellProperties,
  WaterGridFeature,
  WaterGridGeoJSON,
} from '../../types/ml';
import {
  ALERT_LABEL_META,
  formatCiDays,
  formatDaysToDry,
  formatLat,
  formatLng,
  getWaterStressColor,
  toPercent,
} from '../../utils/mlFormatting';

const MUDUMALAI_CENTER: [number, number] = [11.58, 76.55];
const DEFAULT_ZOOM = 10;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildWaterTooltipHtml(props: WaterCellProperties): string {
  const cellId = escapeHtml(props.cell_id);
  const reserve = escapeHtml(props.reserve);
  const week = escapeHtml(props.week);
  const daysText = escapeHtml(formatDaysToDry(props.days_to_dry));
  const ciText = escapeHtml(formatCiDays(props.ci_days));
  const stressPct = Math.round(props.stress_0_1 * 100);
  return `
    <div style="display:flex;flex-direction:column;gap:3px;">
      <strong style="font-family:var(--font-mono);color:#fff;">${cellId} &bull; ${reserve}</strong>
      <span>Days to dry: <strong>${daysText}</strong></span>
      <span>90% CI: <strong>${ciText}</strong></span>
      <span>Stress: <strong>${stressPct}%</strong> (${week})</span>
    </div>
  `;
}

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

interface AlertClusterLayerProps {
  alerts: VerifiedAlert[];
  selectedAlertId: string | null;
  visible: boolean;
  onSelectAlert?: (alert: VerifiedAlert) => void;
}

const AlertClusterLayer: React.FC<AlertClusterLayerProps> = ({
  alerts,
  selectedAlertId,
  visible,
  onSelectAlert,
}) => {
  const map = useMap();
  const clusterRef = useRef<L.MarkerClusterGroup | null>(null);
  const onSelectRef = useRef(onSelectAlert);
  onSelectRef.current = onSelectAlert;

  useEffect(() => {
    if (clusterRef.current) {
      map.removeLayer(clusterRef.current);
      clusterRef.current = null;
    }
    if (!visible || alerts.length === 0) return;

    const labelByMarker = new WeakMap<L.Layer, AlertLabel>();

    const clusterGroup = L.markerClusterGroup({
      chunkedLoading: true,
      maxClusterRadius: 45,
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      iconCreateFunction: (cluster) => {
        const children = cluster.getAllChildMarkers();
        let accent = '#94a3b8';
        for (const child of children) {
          const lbl = labelByMarker.get(child);
          if (lbl === 'verified') {
            accent = '#ef4444';
            break;
          }
          if (lbl === 'uncertain') {
            accent = '#f59e0b';
          }
        }
        const count = cluster.getChildCount();
        return L.divIcon({
          html: `<div class="vd-cluster-badge" style="border:2px solid ${accent};">${count}</div>`,
          className: 'vd-cluster-marker',
          iconSize: L.point(34, 34),
        });
      },
    });

    const markers: L.Marker[] = alerts.map((alert) => {
      const meta = ALERT_LABEL_META[alert.label];
      const isSelected = alert.id === selectedAlertId;
      const size = isSelected ? 18 : 13;
      const marker = L.marker([alert.lat, alert.lng], {
        icon: L.divIcon({
          className: 'vd-alert-dot-wrap',
          html: `<span class="vd-alert-dot${isSelected ? ' is-selected' : ''}" style="background:${meta.color};"></span>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        }),
      });
      labelByMarker.set(marker, alert.label);
      marker.bindTooltip(
        `<div style="display:flex;flex-direction:column;gap:2px;">
          <strong style="font-family:var(--font-mono);">${escapeHtml(alert.id)}</strong>
          <span>${escapeHtml(alert.reserve)} &bull; ${escapeHtml(meta.text.replace('_', ' '))} (${toPercent(alert.p_fire)}%)</span>
          <span style="color:#94a3b8;font-size:0.72rem;">${escapeHtml(alert.date)}</span>
        </div>`,
        { direction: 'top', offset: [0, -6], className: 'vd-map-tooltip' }
      );
      marker.on('click', () => {
        onSelectRef.current?.(alert);
      });
      return marker;
    });

    clusterGroup.addLayers(markers);
    map.addLayer(clusterGroup);
    clusterRef.current = clusterGroup;

    return () => {
      if (clusterRef.current) {
        map.removeLayer(clusterRef.current);
        clusterRef.current = null;
      }
    };
  }, [map, alerts, selectedAlertId, visible]);

  return null;
};

interface WaterGridCanvasLayerProps {
  waterGrid: WaterGridGeoJSON | null;
  visible: boolean;
  highlightedCellId: string | null;
}

const WaterGridCanvasLayer: React.FC<WaterGridCanvasLayerProps> = ({
  waterGrid,
  visible,
  highlightedCellId,
}) => {
  const map = useMap();
  const layerRef = useRef<L.GeoJSON | null>(null);
  const highlightedRef = useRef<string | null>(highlightedCellId);
  highlightedRef.current = highlightedCellId;

  useEffect(() => {
    if (layerRef.current) {
      map.removeLayer(layerRef.current);
      layerRef.current = null;
    }
    if (!visible || !waterGrid) return;

    const geoLayer = L.geoJSON(waterGrid as GeoJSON.GeoJsonObject, {
      style: (feature) => {
        const props = feature?.properties as WaterCellProperties | undefined;
        const fillColor = getWaterStressColor(props?.stress_0_1 ?? 0);
        const isHighlighted = props?.cell_id === highlightedRef.current;
        return {
          color: isHighlighted ? '#ffffff' : fillColor,
          weight: isHighlighted ? 3 : 0.75,
          opacity: isHighlighted ? 1 : 0.65,
          fillColor,
          fillOpacity: isHighlighted ? 0.72 : 0.38,
        };
      },
      onEachFeature: (feature, layer) => {
        const props = feature.properties as WaterCellProperties;
        layer.bindTooltip(() => buildWaterTooltipHtml(props), {
          sticky: true,
          className: 'vd-map-tooltip',
        });
      },
    });

    geoLayer.addTo(map);
    layerRef.current = geoLayer;

    return () => {
      if (layerRef.current) {
        map.removeLayer(layerRef.current);
        layerRef.current = null;
      }
    };
  }, [map, waterGrid, visible]);

  useEffect(() => {
    const geoLayer = layerRef.current;
    if (!geoLayer) return;
    geoLayer.setStyle((feature) => {
      const props = feature?.properties as WaterCellProperties | undefined;
      const fillColor = getWaterStressColor(props?.stress_0_1 ?? 0);
      const isHighlighted = props?.cell_id === highlightedCellId;
      return {
        color: isHighlighted ? '#ffffff' : fillColor,
        weight: isHighlighted ? 3 : 0.75,
        opacity: isHighlighted ? 1 : 0.65,
        fillColor,
        fillOpacity: isHighlighted ? 0.72 : 0.38,
      };
    });
    if (highlightedCellId) {
      geoLayer.eachLayer((subLayer) => {
        const feature = (subLayer as L.GeoJSON & { feature?: WaterGridFeature }).feature;
        if (feature?.properties?.cell_id === highlightedCellId && 'bringToFront' in subLayer) {
          (subLayer as L.Path).bringToFront();
        }
      });
    }
  }, [highlightedCellId]);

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
  waterWeek?: string | null;
  showWaterLayer?: boolean;
  onToggleWaterLayer?: (next: boolean) => void;
  highlightedCellId?: string | null;
  alertsLoading?: boolean;
  alertsError?: string | null;
  waterLoading?: boolean;
  waterError?: string | null;
  onRetryAlerts?: () => void;
  onRetryWater?: () => void;
}

export const TacticalMap: React.FC<TacticalMapProps> = ({
  incidents,
  onSelectIncident,
  selectedIncidentId,
  alerts = [],
  selectedAlertId = null,
  onSelectAlert,
  waterGrid = null,
  waterWeek = null,
  showWaterLayer,
  onToggleWaterLayer,
  highlightedCellId = null,
  alertsLoading = false,
  alertsError = null,
  waterLoading = false,
  waterError = null,
  onRetryAlerts,
  onRetryWater,
}) => {
  const [showAlerts, setShowAlerts] = useState<boolean>(true);
  const [internalShowWater, setInternalShowWater] = useState<boolean>(true);
  const [showIncidents, setShowIncidents] = useState<boolean>(true);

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
      return `${formatLat(selectedAlert.lat)}, ${formatLng(selectedAlert.lng)} • ${selectedAlert.reserve.toUpperCase()}`;
    }
    return '11.5800° N, 76.5500° E • MUDUMALAI, WESTERN GHATS';
  }, [highlightedFeature, highlightedCellId, selectedAlert]);

  const isLoading = alertsLoading || waterLoading;
  const combinedErrors = [
    alertsError ? { msg: alertsError, retry: onRetryAlerts } : null,
    waterError ? { msg: waterError, retry: onRetryWater } : null,
  ].filter((x): x is { msg: string; retry: (() => void) | undefined } => x !== null);

  return (
    <div
      className="glass-panel"
      style={{
        height: '100%',
        minHeight: '500px',
        padding: '20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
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
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <Navigation size={18} color="var(--emerald-primary)" aria-hidden="true" />
          <h3 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-main)' }}>
            Western Ghats GIS • Mudumalai &amp; Sathyamangalam
          </h3>
          {waterWeek && (
            <span className="badge badge-ai" style={{ fontSize: '0.68rem', padding: '2px 8px' }}>
              Forecast for {waterWeek}
            </span>
          )}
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
            <Droplets size={13} aria-hidden="true" /> Water Stress ({waterGrid?.features.length ?? 0})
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
        {isLoading && (
          <div
            style={{
              position: 'absolute',
              top: '12px',
              right: '12px',
              zIndex: 500,
              padding: '8px 12px',
              borderRadius: 'var(--radius-sm)',
              background: 'rgba(9, 13, 22, 0.9)',
              border: '1px solid rgba(6, 182, 212, 0.45)',
              display: 'flex',
              alignItems: 'center',
              gap: '10px',
              color: 'var(--text-main)',
              fontSize: '0.78rem',
            }}
          >
            <progress aria-label="Loading map layers" style={{ width: '72px' }} />
            <span>
              {alertsLoading && waterLoading
                ? 'Loading alerts & water grid...'
                : alertsLoading
                  ? 'Loading fire alerts...'
                  : 'Loading 1 km water grid...'}
            </span>
          </div>
        )}

        {combinedErrors.length > 0 && (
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
              background: 'rgba(127, 29, 29, 0.94)',
              border: '1px solid var(--rose-danger)',
              color: '#fff',
              fontSize: '0.8rem',
              display: 'flex',
              flexDirection: 'column',
              gap: '6px',
            }}
          >
            {combinedErrors.map((errItem, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '10px',
                  flexWrap: 'wrap',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <AlertTriangle size={15} aria-hidden="true" />
                  {errItem.msg}
                </span>
                {errItem.retry && (
                  <button
                    type="button"
                    onClick={errItem.retry}
                    style={{
                      minHeight: '26px',
                      padding: '3px 10px',
                      borderRadius: '4px',
                      border: '1px solid rgba(255, 255, 255, 0.35)',
                      background: 'rgba(255, 255, 255, 0.14)',
                      color: '#fff',
                      fontSize: '0.74rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                    }}
                  >
                    <RefreshCw size={12} aria-hidden="true" /> Retry
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <MapContainer
          center={MUDUMALAI_CENTER}
          zoom={DEFAULT_ZOOM}
          preferCanvas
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

          <WaterGridCanvasLayer
            waterGrid={waterGrid}
            visible={waterLayerVisible}
            highlightedCellId={highlightedCellId}
          />

          <AlertClusterLayer
            alerts={alerts}
            selectedAlertId={selectedAlertId}
            visible={showAlerts}
            onSelectAlert={onSelectAlert}
          />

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

        {/* Status & Alert Pins Legend Overlay */}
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

      {/* Water-Stress Layer Legend */}
      {waterLayerVisible && (
        <div
          aria-label="Water-stress layer legend"
          style={{
            padding: '10px 14px',
            borderRadius: 'var(--radius-sm)',
            background: 'rgba(0, 0, 0, 0.3)',
            border: '1px solid var(--border-glass)',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            fontSize: '0.76rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '10px' }}>
            <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>
              Water Stress Scale ({waterWeek ? `Forecast for ${waterWeek}` : '1 km cells'})
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontFamily: 'var(--font-mono)', fontSize: '0.72rem' }}>
              <span style={{ color: '#10b981' }}>0.0</span>
              <span
                aria-hidden="true"
                style={{
                  width: '110px',
                  height: '8px',
                  borderRadius: '9999px',
                  background: 'linear-gradient(90deg, #10b981 0%, #f59e0b 50%, #ef4444 100%)',
                }}
              />
              <span style={{ color: '#ef4444' }}>1.0</span>
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 18px', color: 'var(--text-muted)' }}>
            <span>
              <strong style={{ color: 'var(--text-main)' }}>Forecast cells:</strong> chance water halves within 32 days
            </span>
            <span>
              <strong style={{ color: 'var(--text-main)' }}>Other cells:</strong> distance to nearest open water (1.0 = 5 km or more)
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
