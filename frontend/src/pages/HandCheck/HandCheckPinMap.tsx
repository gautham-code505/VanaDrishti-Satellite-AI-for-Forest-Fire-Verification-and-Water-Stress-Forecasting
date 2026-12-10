import React, { useEffect } from 'react';
import { CircleMarker, MapContainer, TileLayer, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';

interface HandCheckPinMapProps {
  lat: number;
  lng: number;
}

const RecenterMap: React.FC<{ lat: number; lng: number }> = ({ lat, lng }) => {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng], 12, { animate: false });
  }, [lat, lng, map]);
  return null;
};

export const HandCheckPinMap: React.FC<HandCheckPinMapProps> = ({ lat, lng }) => {
  return (
    <div
      style={{
        width: '100%',
        height: '160px',
        borderRadius: 'var(--radius-sm)',
        overflow: 'hidden',
        border: '1px solid var(--border-glass)',
      }}
    >
      <MapContainer
        center={[lat, lng]}
        zoom={12}
        maxZoom={16}
        scrollWheelZoom={false}
        style={{ width: '100%', height: '100%' }}
      >
        <TileLayer
          url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}"
          attribution="Tiles &copy; Esri"
          maxZoom={16}
        />
        <TileLayer
          url="https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}"
          maxZoom={16}
        />
        <CircleMarker
          center={[lat, lng]}
          radius={7}
          pathOptions={{
            color: '#EAB308',
            weight: 2.5,
            fillColor: '#7C3AED',
            fillOpacity: 0.85,
          }}
        />
        <RecenterMap lat={lat} lng={lng} />
      </MapContainer>
    </div>
  );
};
