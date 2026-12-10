import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CircleMarker,
  GeoJSON,
  MapContainer,
  Rectangle,
  TileLayer,
  Tooltip,
  useMap,
} from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { GeoUnit, InboxEvent } from '../../types/events';
import { fetchGeoUnits } from '../../services/eventsService';
import { usePrefersReducedMotion } from '../../hooks/useMotion';

const DEFAULT_CENTER: [number, number] = [11.58, 76.55];
const DEFAULT_ZOOM = 9;
const ESRI_ATTRIBUTION =
  'Tiles &copy; Esri &mdash; Esri, HERE, Garmin, &copy; OpenStreetMap contributors';

interface InboxMapProps {
  events: InboxEvent[];
  selectedEventId: string | null;
  onSelectEvent: (eventId: string) => void;
  height?: string;
}

function useDocumentTheme(): 'light' | 'dark' {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' &&
    document.documentElement.getAttribute('data-theme') === 'dark'
      ? 'dark'
      : 'light'
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const el = document.documentElement;
    const observer = new MutationObserver(() => {
      setTheme(el.getAttribute('data-theme') === 'dark' ? 'dark' : 'light');
    });
    observer.observe(el, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  return theme;
}

const MapFocusController: React.FC<{
  selectedEvent: InboxEvent | null;
  events: InboxEvent[];
}> = ({ selectedEvent, events }) => {
  const map = useMap();
  const reducedMotion = usePrefersReducedMotion();
  const hasFittedInitial = useRef(false);

  useEffect(() => {
    if (selectedEvent && Number.isFinite(selectedEvent.lat) && Number.isFinite(selectedEvent.lng)) {
      if (reducedMotion) {
        map.setView([selectedEvent.lat, selectedEvent.lng], Math.max(map.getZoom(), 11), {
          animate: false,
        });
      } else {
        map.flyTo([selectedEvent.lat, selectedEvent.lng], Math.max(map.getZoom(), 11), {
          duration: 0.55,
        });
      }
      return;
    }

    if (!hasFittedInitial.current && events.length > 0) {
      const valid = events.filter((e) => Number.isFinite(e.lat) && Number.isFinite(e.lng));
      if (valid.length > 0) {
        const bounds = L.latLngBounds(valid.map((e) => [e.lat, e.lng] as [number, number]));
        if (bounds.isValid()) {
          map.fitBounds(bounds.pad(0.2), { maxZoom: 11, animate: false });
          hasFittedInitial.current = true;
        }
      }
    }
  }, [selectedEvent, events, map, reducedMotion]);

  return null;
};

export const InboxMap: React.FC<InboxMapProps> = ({
  events,
  selectedEventId,
  onSelectEvent,
  height = '540px',
}) => {
  const theme = useDocumentTheme();
  const [reserves, setReserves] = useState<GeoUnit[]>([]);

  useEffect(() => {
    let cancelled = false;
    fetchGeoUnits('RESERVE', true)
      .then((units) => {
        if (!cancelled) setReserves(units);
      })
      .catch(() => {
        // Reserve outlines are non-critical; map still renders event markers
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const selectedEvent = useMemo(
    () => events.find((e) => e.id === selectedEventId) ?? null,
    [events, selectedEventId]
  );

  const reserveFeatureCollection = useMemo(() => {
    const features = reserves
      .filter((r) => r.geometry && typeof r.geometry === 'object')
      .map((r) => ({
        type: 'Feature' as const,
        properties: { id: r.id, name: r.name, reserve: r.reserve },
        geometry: r.geometry as GeoJSON.Geometry,
      }));
    return {
      type: 'FeatureCollection' as const,
      features,
    };
  }, [reserves]);

  const baseTileUrl =
    theme === 'dark'
      ? 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'
      : 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}';

  const refTileUrl =
    theme === 'dark'
      ? 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'
      : 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}';

  const reserveStroke = theme === 'dark' ? '#63C79A' : '#1F4D3A';

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height,
        borderRadius: 'var(--radius-md)',
        overflow: 'hidden',
        border: '1px solid var(--border-glass)',
        background: 'var(--bg-surface)',
      }}
    >
      <MapContainer
        center={DEFAULT_CENTER}
        zoom={DEFAULT_ZOOM}
        maxZoom={16}
        style={{ width: '100%', height: '100%' }}
        scrollWheelZoom
      >
        <TileLayer key={`base-${theme}`} url={baseTileUrl} attribution={ESRI_ATTRIBUTION} maxZoom={16} />
        <TileLayer key={`ref-${theme}`} url={refTileUrl} maxZoom={16} />

        {reserveFeatureCollection.features.length > 0 && (
          <GeoJSON
            key={`reserves-${theme}-${reserveFeatureCollection.features.length}`}
            data={reserveFeatureCollection}
            style={{
              color: reserveStroke,
              weight: 1.5,
              opacity: 0.7,
              fillColor: reserveStroke,
              fillOpacity: 0.04,
            }}
            onEachFeature={(feature, layer) => {
              const name = feature.properties?.name;
              if (name) {
                layer.bindTooltip(String(name), { sticky: true });
              }
            }}
          />
        )}

        {events.map((ev) => {
          if (!Number.isFinite(ev.lat) || !Number.isFinite(ev.lng)) return null;
          const isSelected = ev.id === selectedEventId;

          if (ev.family === 'WATER') {
            // Render WATER events as 1 km cell (~0.0045 deg half-width), never point coordinates
            const d = 0.0045;
            const bounds: [[number, number], [number, number]] = [
              [ev.lat - d, ev.lng - d],
              [ev.lat + d, ev.lng + d],
            ];
            return (
              <Rectangle
                key={ev.id}
                bounds={bounds}
                pathOptions={{
                  color: isSelected ? '#1B1F1D' : '#2B7BB9',
                  weight: isSelected ? 2.5 : 1.5,
                  fillColor: ev.priority === 'P1' ? '#E4572E' : '#2B7BB9',
                  fillOpacity: isSelected ? 0.55 : 0.35,
                }}
                eventHandlers={{
                  click: () => onSelectEvent(ev.id),
                }}
              >
                <Tooltip>
                  <div style={{ fontSize: '12px', lineHeight: 1.4 }}>
                    <strong>
                      {ev.priority} · {ev.title}
                    </strong>
                    <div>{ev.reserve} (1 km water cell)</div>
                    <div>State: {ev.state}</div>
                  </div>
                </Tooltip>
              </Rectangle>
            );
          }

          return (
            <CircleMarker
              key={ev.id}
              center={[ev.lat, ev.lng]}
              radius={isSelected ? 9 : 6}
              pathOptions={{
                color: isSelected ? '#1B1F1D' : '#FFFFFF',
                weight: isSelected ? 2.5 : 1.5,
                fillColor: ev.family === 'FOREST' ? '#7C3AED' : '#E4572E',
                fillOpacity: 0.9,
              }}
              eventHandlers={{
                click: () => onSelectEvent(ev.id),
              }}
            >
              <Tooltip>
                <div style={{ fontSize: '12px', lineHeight: 1.4 }}>
                  <strong>
                    {ev.priority} · {ev.title}
                  </strong>
                  <div>{ev.reserve}</div>
                  <div>State: {ev.state}</div>
                </div>
              </Tooltip>
            </CircleMarker>
          );
        })}

        <MapFocusController selectedEvent={selectedEvent} events={events} />
      </MapContainer>

      <div
        aria-label="Inbox map legend"
        style={{
          position: 'absolute',
          left: '10px',
          bottom: '10px',
          zIndex: 500,
          background: 'var(--bg-card)',
          border: '1px solid var(--border-glass)',
          borderRadius: 'var(--radius-sm)',
          padding: '8px 10px',
          fontSize: '0.72rem',
          color: 'var(--text-main)',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span
            aria-hidden="true"
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: '#E4572E',
              display: 'inline-block',
            }}
          />
          <span>Fire event</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span
            aria-hidden="true"
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '50%',
              background: '#7C3AED',
              display: 'inline-block',
            }}
          />
          <span>Clearing alert</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span
            aria-hidden="true"
            style={{
              width: '8px',
              height: '8px',
              borderRadius: '2px',
              background: '#2B7BB9',
              display: 'inline-block',
            }}
          />
          <span>Water 1 km cell</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
          <span
            aria-hidden="true"
            style={{
              width: '10px',
              height: '2px',
              background: reserveStroke,
              display: 'inline-block',
            }}
          />
          <span>Reserve boundary</span>
        </div>
      </div>
    </div>
  );
};
