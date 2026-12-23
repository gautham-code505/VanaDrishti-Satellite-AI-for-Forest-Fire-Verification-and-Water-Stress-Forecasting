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
  RefreshCw,
  Shield,
  Thermometer,
  Trees,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { useModules } from '../../contexts/ModulesContext';
import {
  fetchEvents,
  fetchStressGrid,
  getLastCachedStressGrid,
} from '../../services/eventsService';
import type {
  InboxEvent,
  StressCellProperties,
  StressGridGeoJSON,
  StressLevel,
} from '../../types/events';
import {
  STRESS_COMPONENT_LABELS,
  STRESS_LEVEL_COLOR,
} from '../../utils/stressFormatting';
import { AlertYearFilter } from '../../hooks/useMlData';
import { usePrefersReducedMotion } from '../../hooks/useMotion';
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

function buildStressPopupHtml(props: StressCellProperties): string {
  const cellId = escapeHtml(props.cell_id);
  const reserve = escapeHtml(props.reserve);
  const level = escapeHtml(props.level);
  const levelColor = STRESS_LEVEL_COLOR[props.level] ?? '#2B7BB9';
  const indexVal = Number.isFinite(props.index) ? props.index.toFixed(2) : '—';

  const barRow = (label: string, val: number | null) => {
    if (val === null || val === undefined) {
      return `
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px;margin-top:4px;">
          <span>${escapeHtml(label)}</span>
          <span style="color:#5E6660;font-style:italic;">no open water</span>
        </div>`;
    }
    const pct = Math.max(0, Math.min(100, Math.round(val * 100)));
    return `
      <div style="margin-top:4px;">
        <div style="display:flex;justify-content:space-between;font-size:11px;">
          <span>${escapeHtml(label)}</span>
          <span style="font-family:monospace;font-weight:600;">${pct}%</span>
        </div>
        <div style="height:5px;border-radius:3px;background:#EAE2D3;overflow:hidden;margin-top:2px;">
          <div style="height:100%;width:${pct}%;background:${levelColor};"></div>
        </div>
      </div>`;
  };

  const forecastHtml =
    props.forecast !== null && props.forecast !== undefined
      ? `<div style="margin-top:8px;padding-top:6px;border-top:1px solid #D6CCB9;font-size:11px;">
           <div style="font-weight:700;margin-bottom:2px;">Next period forecast</div>
           <div>Water loss next period: <strong>${Math.round(props.forecast.waterLossNext * 100)}%</strong></div>
           <div>Fire chance next period: <strong>${Math.round(props.forecast.fireProbNext * 100)}%</strong></div>
         </div>`
      : '';

  return `
    <div style="min-width:210px;font-family:'Public Sans',sans-serif;color:#1B1F1D;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:4px;">
        <strong style="font-family:monospace;font-size:12px;">${cellId}</strong>
        <span style="padding:1px 6px;border-radius:4px;font-size:10px;font-weight:700;text-transform:uppercase;background:${levelColor};color:#FFFFFF;">${level}</span>
      </div>
      <div style="font-size:12px;margin-bottom:6px;">
        ${reserve} · Index: <strong>${indexVal}</strong>
      </div>
      ${barRow(STRESS_COMPONENT_LABELS.ndmi, props.components?.ndmi ?? null)}
      ${barRow(STRESS_COMPONENT_LABELS.rain, props.components?.rain ?? null)}
      ${barRow(STRESS_COMPONENT_LABELS.lst, props.components?.lst ?? null)}
      ${barRow(STRESS_COMPONENT_LABELS.water, props.components?.water ?? null)}
      ${forecastHtml}
    </div>
  `;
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
      <strong style="font-family:var(--font-mono);">${cellId} &bull; ${reserve}</strong>
      <span>Days to dry: <strong>${daysText}</strong></span>
      <span>90% CI: <strong>${ciText}</strong></span>
      <span>Stress: <strong>${stressPct}%</strong> (${week})</span>
    </div>
  `;
}

interface StressGridCanvasLayerProps {
  stressGrid: StressGridGeoJSON | null;
  visible: boolean;
}

const StressGridCanvasLayer: React.FC<StressGridCanvasLayerProps> = ({
  stressGrid,
  visible,
}) => {
  const map = useMap();
  const layerRef = useRef<L.GeoJSON | null>(null);

  useEffect(() => {
    if (layerRef.current) {
      map.removeLayer(layerRef.current);
      layerRef.current = null;
    }
    if (!visible || !stressGrid) return;

    const geoLayer = L.geoJSON(stressGrid as GeoJSON.GeoJsonObject, {
      style: (feature) => {
        const props = feature?.properties as StressCellProperties | undefined;
        const level = (props?.level ?? 'normal') as StressLevel;
        const fillColor = STRESS_LEVEL_COLOR[level] ?? STRESS_LEVEL_COLOR.normal;
        return {
          color: fillColor,
          weight: 0.9,
          opacity: 0.75,
          fillColor,
          fillOpacity: 0.45,
        };
      },
      onEachFeature: (feature, layer) => {
        const props = feature.properties as StressCellProperties;
        layer.bindPopup(() => buildStressPopupHtml(props), { maxWidth: 280 });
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
  }, [map, stressGrid, visible]);

  return null;
};

interface MapFocusControllerProps {
  selectedAlert: VerifiedAlert | null;
  highlightedFeature: WaterGridFeature | null;
  disableAlertFlyTo?: boolean;
  replayKey?: string | null;
  replayBoundsPoints?: [number, number][];
}

const MapFocusController: React.FC<MapFocusControllerProps> = ({
  selectedAlert,
  highlightedFeature,
  disableAlertFlyTo = false,
  replayKey = null,
  replayBoundsPoints,
}) => {
  const map = useMap();
  const reducedMotion = usePrefersReducedMotion();
  const fittedReplayKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!replayKey) {
      fittedReplayKeyRef.current = null;
      return;
    }
    if (
      replayBoundsPoints &&
      replayBoundsPoints.length > 0 &&
      fittedReplayKeyRef.current !== replayKey
    ) {
      fittedReplayKeyRef.current = replayKey;
      const bounds = L.latLngBounds(replayBoundsPoints);
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 12, animate: !reducedMotion });
    }
  }, [replayKey, replayBoundsPoints, map, reducedMotion]);

  useEffect(() => {
    if (highlightedFeature) {
      const ring = highlightedFeature.geometry.coordinates[0] ?? [];
      if (ring.length > 0) {
        const bounds = L.latLngBounds(
          ring.map(([lng, lat]) => [lat, lng] as [number, number])
        );
        map.fitBounds(bounds.pad(1.5), { maxZoom: 13, animate: !reducedMotion });
      }
      return;
    }

    if (selectedAlert && !disableAlertFlyTo) {
      map.flyTo([selectedAlert.lat, selectedAlert.lng], Math.max(map.getZoom(), 11), {
        animate: !reducedMotion,
        duration: reducedMotion ? 0 : 0.6,
      });
    }
  }, [highlightedFeature, selectedAlert, disableAlertFlyTo, map, reducedMotion]);

  return null;
};

interface AlertClusterLayerProps {
  alerts: VerifiedAlert[];
  selectedAlertId: string | null;
  visible: boolean;
  disableClustering?: boolean;
  onSelectAlert?: (alert: VerifiedAlert) => void;
}

const AlertClusterLayer: React.FC<AlertClusterLayerProps> = ({
  alerts,
  selectedAlertId,
  visible,
  disableClustering = false,
  onSelectAlert,
}) => {
  const map = useMap();
  const clusterRef = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelectAlert);
  onSelectRef.current = onSelectAlert;

  useEffect(() => {
    if (clusterRef.current) {
      map.removeLayer(clusterRef.current);
      clusterRef.current = null;
    }
    if (!visible || alerts.length === 0) return;

    const labelByMarker = new WeakMap<L.Layer, AlertLabel>();

    const layerGroup: L.LayerGroup = disableClustering
      ? L.layerGroup()
      : L.markerClusterGroup({
          chunkedLoading: true,
          maxClusterRadius: 45,
          showCoverageOnHover: false,
          spiderfyOnMaxZoom: true,
          iconCreateFunction: (cluster) => {
            const children = cluster.getAllChildMarkers();
            let accent = '#8A8F98';
            for (const child of children) {
              const lbl = labelByMarker.get(child);
              if (lbl === 'verified') {
                accent = '#E4572E';
                break;
              }
              if (lbl === 'uncertain') {
                accent = '#B86B11';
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
          html: `${alert.label === 'verified' ? '<span class="vd-alert-pulse"></span>' : ''}<span class="vd-alert-dot${isSelected ? ' is-selected' : ''}" style="background:${meta.color};"></span>`,
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        }),
      });
      labelByMarker.set(marker, alert.label);
      const reasonsHtml =
        alert.top_reasons && alert.top_reasons.length > 0
          ? `<div style="margin-top:3px;font-size:0.72rem;color:var(--text-muted);max-width:220px;white-space:normal;">${alert.top_reasons
              .slice(0, 3)
              .map((r) => `• ${escapeHtml(r)}`)
              .join('<br/>')}</div>`
          : '';
      marker.bindTooltip(
        `<div style="display:flex;flex-direction:column;gap:2px;">
          <strong style="font-family:var(--font-mono);">${escapeHtml(alert.id)}</strong>
          <span>${escapeHtml(alert.reserve)} &bull; ${escapeHtml(meta.text.replace('_', ' '))} (${toPercent(alert.p_fire)}%)</span>
          <span style="color:var(--text-dim);font-size:0.72rem;">${escapeHtml(alert.date)}</span>
          ${reasonsHtml}
        </div>`,
        { direction: 'top', offset: [0, -6], className: 'vd-map-tooltip' }
      );
      marker.on('click', () => {
        onSelectRef.current?.(alert);
      });
      return marker;
    });

    if (disableClustering) {
      for (const marker of markers) {
        layerGroup.addLayer(marker);
      }
    } else {
      (layerGroup as L.MarkerClusterGroup).addLayers(markers);
    }
    map.addLayer(layerGroup);
    clusterRef.current = layerGroup;

    return () => {
      if (clusterRef.current) {
        map.removeLayer(clusterRef.current);
        clusterRef.current = null;
      }
    };
  }, [map, alerts, selectedAlertId, visible, disableClustering]);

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
          color: isHighlighted ? '#1B1F1D' : fillColor,
          weight: isHighlighted ? 3 : 0.75,
          opacity: isHighlighted ? 1 : 0.65,
          fillColor,
          fillOpacity: isHighlighted ? 0.75 : 0.42,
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
        color: isHighlighted ? '#1B1F1D' : fillColor,
        weight: isHighlighted ? 3 : 0.75,
        opacity: isHighlighted ? 1 : 0.65,
        fillColor,
        fillOpacity: isHighlighted ? 0.75 : 0.42,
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
  alertYear?: AlertYearFilter;
  onChangeAlertYear?: (year: AlertYearFilter) => void;
  alertsLoading?: boolean;
  alertsError?: string | null;
  waterLoading?: boolean;
  waterError?: string | null;
  onRetryAlerts?: () => void;
  onRetryWater?: () => void;
  theme?: 'light' | 'dark';
  isReplaying?: boolean;
  replayKey?: string | null;
  replayBoundsPoints?: [number, number][];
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
  alertYear,
  onChangeAlertYear,
  alertsLoading = false,
  alertsError = null,
  waterLoading = false,
  waterError = null,
  onRetryAlerts,
  onRetryWater,
  theme: propTheme,
  isReplaying = false,
  replayKey = null,
  replayBoundsPoints,
}) => {
  const { user } = useAuth();
  const [observedTheme, setObservedTheme] = useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-theme') === 'dark'
      ? 'dark'
      : 'light'
  );
  useEffect(() => {
    if (propTheme || typeof document === 'undefined') return;
    const sync = () => {
      setObservedTheme(
        document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
      );
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, [propTheme]);
  const mapTheme = propTheme ?? observedTheme;
  const tileBaseUrl =
    mapTheme === 'dark'
      ? 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'
      : 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}';
  const tileLabelsUrl =
    mapTheme === 'dark'
      ? 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'
      : 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}';

  const { hasLayer } = useModules();
  const fireLayerEnabled = hasLayer('fire-alerts');
  const waterLayerEnabled = hasLayer('water-stress');
  const stressLayerEnabled = hasLayer('dry-season-stress');
  const clearingLayerEnabled = hasLayer('clearing-alerts');

  const [showAlerts, setShowAlerts] = useState<boolean>(true);
  const [internalShowWater, setInternalShowWater] = useState<boolean>(true);
  const [showStressLayer, setShowStressLayer] = useState<boolean>(false);
  const [showClearingLayer, setShowClearingLayer] = useState<boolean>(true);
  const [clearingEvents, setClearingEvents] = useState<InboxEvent[]>([]);
  const [stressGrid, setStressGrid] = useState<StressGridGeoJSON | null>(null);
  const [stressLoading, setStressLoading] = useState<boolean>(false);
  const [stressError, setStressError] = useState<string | null>(null);
  const [stressOfflineAt, setStressOfflineAt] = useState<string | null>(null);
  const [showIncidents, setShowIncidents] = useState<boolean>(true);
  const reserveTitle = user?.reserve ?? 'All reserves';

  useEffect(() => {
    if (!showStressLayer || !stressLayerEnabled || stressGrid) return;
    let cancelled = false;
    setStressLoading(true);
    setStressError(null);
    fetchStressGrid(user?.reserve ?? undefined)
      .then(async (grid) => {
        if (cancelled) return;
        setStressGrid(grid);
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          const cached = await getLastCachedStressGrid();
          if (!cancelled) setStressOfflineAt(cached?.savedAt ?? new Date().toISOString());
        } else {
          setStressOfflineAt(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setStressOfflineAt(null);
          setStressError(err instanceof Error ? err.message : 'Unable to load dry-season stress.');
        }
      })
      .finally(() => {
        if (!cancelled) setStressLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [showStressLayer, stressLayerEnabled, stressGrid, user?.reserve]);

  useEffect(() => {
    if (!clearingLayerEnabled) {
      setClearingEvents([]);
      return;
    }
    let cancelled = false;
    fetchEvents({ family: 'FOREST', limit: 200 })
      .then((res) => {
        if (!cancelled) setClearingEvents(res.items);
      })
      .catch(() => {
        if (!cancelled) setClearingEvents([]);
      });
    return () => {
      cancelled = true;
    };
  }, [clearingLayerEnabled]);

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
    return `11.5800° N, 76.5500° E · ${reserveTitle.toUpperCase()}`;
  }, [highlightedFeature, highlightedCellId, selectedAlert]);

  const isLoading = alertsLoading || waterLoading || stressLoading;
  const combinedErrors = [
    alertsError ? { msg: alertsError, retry: onRetryAlerts } : null,
    waterError ? { msg: waterError, retry: onRetryWater } : null,
    stressError ? { msg: stressError, retry: () => setStressGrid(null) } : null,
  ].filter((x): x is { msg: string; retry: (() => void) | undefined } => x !== null);

  return (
    <div
      className="vd-surface"
      style={{
        height: isReplaying ? 'clamp(360px, calc(100vh - 240px), 470px)' : '100%',
        minHeight: isReplaying ? '400px' : '500px',
        padding: isReplaying ? '12px' : '16px',
        display: 'flex',
        flexDirection: 'column',
        gap: isReplaying ? '8px' : '12px',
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
          gap: '12px',
          zIndex: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
          <h3 style={{ fontFamily: 'var(--font-serif)', fontSize: '1.08rem', fontWeight: 600, color: 'var(--text-main)', margin: 0 }}>
            Western Ghats Map · {reserveTitle}
          </h3>
          {waterWeek && (
            <span className="vd-mono" style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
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
            gap: '6px',
            flexWrap: 'wrap',
          }}
        >
          {fireLayerEnabled && (
            <button
              type="button"
              aria-pressed={showAlerts}
              onClick={() => setShowAlerts((v) => !v)}
              className="vd-btn vd-btn-secondary"
              style={{
                minHeight: '32px',
                padding: '0 10px',
                fontSize: '0.78rem',
                borderColor: showAlerts ? 'var(--fire-dot)' : 'var(--border-glass)',
                background: showAlerts ? 'var(--rose-tint)' : 'var(--bg-surface)',
                color: showAlerts ? 'var(--rose-danger)' : 'var(--text-muted)',
              }}
            >
              <Flame size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>Fire Alerts ({alerts.length})</span>
            </button>
          )}

          {waterLayerEnabled && (
            <button
              type="button"
              aria-pressed={waterLayerVisible}
              onClick={toggleWater}
              className="vd-btn vd-btn-secondary"
              style={{
                minHeight: '32px',
                padding: '0 10px',
                fontSize: '0.78rem',
                borderColor: waterLayerVisible ? 'var(--water-dot)' : 'var(--border-glass)',
                background: waterLayerVisible ? 'var(--cyan-tint)' : 'var(--bg-surface)',
                color: waterLayerVisible ? 'var(--cyan-ai)' : 'var(--text-muted)',
              }}
            >
              <Droplets size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>Water Stress ({waterGrid?.features.length ?? 0})</span>
            </button>
          )}

          {stressLayerEnabled && (
            <button
              type="button"
              aria-pressed={showStressLayer}
              onClick={() => setShowStressLayer((v) => !v)}
              className="vd-btn vd-btn-secondary"
              style={{
                minHeight: '32px',
                padding: '0 10px',
                fontSize: '0.78rem',
                borderColor: showStressLayer ? 'var(--amber-warning)' : 'var(--border-glass)',
                background: showStressLayer ? 'var(--amber-tint)' : 'var(--bg-surface)',
                color: showStressLayer ? 'var(--amber-warning)' : 'var(--text-muted)',
              }}
            >
              <Thermometer size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>
                Dry-season stress
                {showStressLayer && stressGrid ? ` (${stressGrid.features.length})` : ''}
              </span>
            </button>
          )}

          {clearingLayerEnabled && (
            <button
              type="button"
              aria-pressed={showClearingLayer}
              onClick={() => setShowClearingLayer((v) => !v)}
              className="vd-btn vd-btn-secondary"
              style={{
                minHeight: '32px',
                padding: '0 10px',
                fontSize: '0.78rem',
                borderColor: showClearingLayer ? '#7C3AED' : 'var(--border-glass)',
                background: showClearingLayer ? 'rgba(124, 58, 237, 0.12)' : 'var(--bg-surface)',
                color: showClearingLayer ? '#7C3AED' : 'var(--text-muted)',
              }}
            >
              <Trees size={15} strokeWidth={1.75} aria-hidden="true" />
              <span>Clearing Alerts ({clearingEvents.length})</span>
            </button>
          )}

          <button
            type="button"
            aria-pressed={showIncidents}
            onClick={() => setShowIncidents((v) => !v)}
            className="vd-btn vd-btn-secondary"
            style={{
              minHeight: '32px',
              padding: '0 10px',
              fontSize: '0.78rem',
              borderColor: showIncidents ? 'var(--emerald-primary)' : 'var(--border-glass)',
              background: showIncidents ? 'var(--emerald-tint)' : 'var(--bg-surface)',
              color: showIncidents ? 'var(--emerald-primary)' : 'var(--text-muted)',
            }}
          >
            <Shield size={15} strokeWidth={1.75} aria-hidden="true" />
            <span>Active Incidents</span>
          </button>
        </div>
      </div>

      {/* Season Slider (2019–2025) */}
      {alertYear !== undefined && onChangeAlertYear && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            flexWrap: 'wrap',
            padding: '8px 12px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-subtle)',
            border: '1px solid var(--border-glass)',
            fontSize: '0.78rem',
          }}
        >
          <label htmlFor="map-season-slider" style={{ fontWeight: 700, color: 'var(--text-main)' }}>
            Fire Season:
          </label>
          <input
            id="map-season-slider"
            type="range"
            min={2019}
            max={2025}
            step={1}
            disabled={alertYear === 'all'}
            value={alertYear === 'all' ? 2025 : Number(alertYear)}
            onChange={(e) => onChangeAlertYear(e.target.value as AlertYearFilter)}
            style={{ accentColor: 'var(--rose-danger)', flex: '1 1 160px', padding: 0, border: 'none', background: 'transparent' }}
          />
          <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 800, color: 'var(--rose-danger)', minWidth: '48px' }}>
            {alertYear === 'all' ? 'All' : alertYear}
          </span>
          <button
            type="button"
            aria-pressed={alertYear === 'all'}
            onClick={() => onChangeAlertYear(alertYear === 'all' ? '2025' : 'all')}
            style={{
              padding: '4px 10px',
              borderRadius: 'var(--radius-sm)',
              border: '1px solid var(--border-glass)',
              background: alertYear === 'all' ? 'var(--emerald-primary)' : 'var(--bg-surface)',
              color: alertYear === 'all' ? '#FFFFFF' : 'var(--text-main)',
              fontSize: '0.72rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            All (2019–2025)
          </button>
        </div>
      )}

      {/* Leaflet Map Surface */}
      <div
        style={{
          flex: 1,
          minHeight: isReplaying ? '300px' : '360px',
          borderRadius: 'var(--radius-sm)',
          border: '1px solid var(--border-glass)',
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
              background: 'var(--bg-surface)',
              border: '1px solid var(--border-glass)',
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
              background: 'var(--rose-danger)',
              color: '#FFFFFF',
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
                      border: '1px solid rgba(255, 255, 255, 0.5)',
                      background: 'rgba(255, 255, 255, 0.2)',
                      color: '#FFFFFF',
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
          style={{ width: '100%', height: '100%', minHeight: isReplaying ? '300px' : '360px' }}
          scrollWheelZoom
        >
          <TileLayer
            key={`base-${mapTheme}`}
            maxZoom={16}
            attribution="Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors"
            url={tileBaseUrl}
          />
          <TileLayer
            key={`ref-${mapTheme}`}
            maxZoom={16}
            url={tileLabelsUrl}
          />

          <MapFocusController
            selectedAlert={selectedAlert}
            highlightedFeature={highlightedFeature}
            disableAlertFlyTo={isReplaying}
            replayKey={replayKey}
            replayBoundsPoints={replayBoundsPoints}
          />

          <WaterGridCanvasLayer
            waterGrid={waterGrid}
            visible={waterLayerEnabled && waterLayerVisible && !isReplaying}
            highlightedCellId={highlightedCellId}
          />

          <StressGridCanvasLayer
            stressGrid={stressGrid}
            visible={stressLayerEnabled && showStressLayer && !isReplaying}
          />

          <AlertClusterLayer
            alerts={alerts}
            selectedAlertId={selectedAlertId}
            visible={fireLayerEnabled && showAlerts}
            disableClustering={isReplaying}
            onSelectAlert={onSelectAlert}
          />

          {clearingLayerEnabled &&
            showClearingLayer &&
            !isReplaying &&
            clearingEvents.map((ev) => {
              if (!Number.isFinite(ev.lat) || !Number.isFinite(ev.lng)) return null;
              const isSelected = ev.id === selectedAlertId;
              return (
                <CircleMarker
                  key={ev.id}
                  center={[ev.lat, ev.lng]}
                  radius={isSelected ? 8 : 6}
                  pathOptions={{
                    color: isSelected ? '#1B1F1D' : '#FFFFFF',
                    weight: isSelected ? 2.5 : 1.5,
                    fillColor: '#7C3AED',
                    fillOpacity: 0.9,
                  }}
                  eventHandlers={{
                    click: () =>
                      onSelectAlert?.({
                        id: ev.id,
                        lat: ev.lat,
                        lng: ev.lng,
                        reserve: ev.reserve as VerifiedAlert['reserve'],
                        date: ev.observedAt,
                        p_fire: ev.confidence ?? 0.5,
                        ci_low: ev.confidenceLow ?? 0.5,
                        ci_high: ev.confidenceHigh ?? 0.5,
                        label: 'uncertain',
                        source: ev.sourceId,
                        top_reasons: [],
                      }),
                  }}
                >
                  <Tooltip direction="top" offset={[0, -6]} className="vd-map-tooltip">
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                      <strong>{ev.title}</strong>
                      <span>
                        {ev.reserve}
                        {typeof ev.details?.areaHa === 'number'
                          ? ` · ${ev.details.areaHa} ha`
                          : ''}
                      </span>
                    </div>
                  </Tooltip>
                </CircleMarker>
              );
            })}

          {/* Active Incidents */}
          {showIncidents &&
            incidents.map((inc) => {
              const isSelected = inc.id === selectedIncidentId;
              return (
                <CircleMarker
                  key={inc.id}
                  center={[inc.location.lat, inc.location.lng]}
                  radius={isSelected ? 11 : 8}
                  pathOptions={{
                    color: '#1F4D3A',
                    weight: isSelected ? 3 : 2,
                    fillColor: '#1F4D3A',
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

        {/* Compact Bordered Legend Overlay (Bottom-Left) */}
        <div
          aria-label="Map legend"
          style={{
            position: 'absolute',
            bottom: '12px',
            left: '12px',
            zIndex: 450,
            maxWidth: 'calc(100% - 24px)',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border-glass)',
            borderRadius: 'var(--radius-sm)',
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            fontSize: '0.72rem',
            color: 'var(--text-main)',
            pointerEvents: 'none',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
            <span className="vd-mono" style={{ fontWeight: 500, color: 'var(--text-muted)' }}>
              {statusLine}
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px' }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 600 }}>
              <span aria-hidden="true" style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#E4572E' }} />
              Verified
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 600 }}>
              <span aria-hidden="true" style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#B86B11' }} />
              Uncertain
            </span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontWeight: 600 }}>
              <span aria-hidden="true" style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#8A8F98' }} />
              Likely false
            </span>
          </div>

          {waterLayerVisible && (
            <div
              style={{
                borderTop: '1px solid var(--border-glass)',
                paddingTop: '6px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 600 }}>Water stress:</span>
                {[0.0, 0.25, 0.5, 0.75, 1.0].map((step) => (
                  <span
                    key={step}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      fontFamily: 'var(--font-mono)',
                      fontSize: '0.68rem',
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        width: '12px',
                        height: '10px',
                        borderRadius: '2px',
                        background: getWaterStressColor(step),
                        border: '1px solid var(--border-glass)',
                      }}
                    />
                    {step.toFixed(step === 0 || step === 1 ? 1 : 2)}
                  </span>
                ))}
              </div>
              <div style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                Forecast cells: chance water halves within 32 days · Other cells: distance to nearest open water (1.0 = 5 km or more)
              </div>
            </div>
          )}

          {stressLayerEnabled && showStressLayer && (
            <div
              style={{
                borderTop: '1px solid var(--border-glass)',
                paddingTop: '6px',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontWeight: 600 }}>Dry-season stress:</span>
                {(['normal', 'moderate', 'high', 'severe'] as StressLevel[]).map((lvl) => (
                  <span
                    key={lvl}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '3px',
                      fontSize: '0.68rem',
                      textTransform: 'capitalize',
                    }}
                  >
                    <span
                      aria-hidden="true"
                      style={{
                        width: '10px',
                        height: '10px',
                        borderRadius: '2px',
                        background: STRESS_LEVEL_COLOR[lvl],
                      }}
                    />
                    {lvl}
                  </span>
                ))}
              </div>
              {stressGrid && (
                <div className="vd-mono" style={{ fontSize: '0.68rem', color: 'var(--text-muted)' }}>
                  Period {stressGrid.period} · {stressGrid.issueDate}
                  {stressOfflineAt
                    ? ` · Offline · last updated ${new Date(stressOfflineAt).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                        hour12: false,
                      })}`
                    : ''}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
