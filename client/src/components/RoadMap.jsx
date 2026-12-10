import { useEffect, useMemo, useState } from 'react';
import { divIcon } from 'leaflet';
import { LayerGroup, LayersControl, MapContainer, Marker, Popup, TileLayer, useMap } from 'react-leaflet';
import { StatusBadge } from './ui/StatusBadge.jsx';

const hosts = 'https://{s}.basemaps.cartocdn.com';
const osmAttribution = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const cartoAttribution = osmAttribution + ' &copy; <a href="https://carto.com/attribution/">CARTO</a>';
const mapKey = import.meta.env.VITE_CARTO_MAP_KEY?.trim();
const query = mapKey ? '?key=' + encodeURIComponent(mapKey) : '';
const center = [12.9716, 77.5946];

const pins = {
  urgent: divIcon({ className: 'civic-map-pin', html: '<span class="pulse-ring-crimson"></span>', iconSize: [14, 14], iconAnchor: [7, 7], popupAnchor: [0, -7] }),
  scheduled: divIcon({ className: 'civic-map-pin', html: '<span class="pulse-ring-amber"></span>', iconSize: [14, 14], iconAnchor: [7, 7], popupAnchor: [0, -7] }),
};

export default function RoadMap({ works }) {
  const [tilesAvailable, setTilesAvailable] = useState(null);

  const tileEvents = useMemo(() => ({
    loading: () => setTilesAvailable(null),
    tileload: () => setTilesAvailable(true),
    tileerror: () => setTilesAvailable((previous) => previous ?? false),
  }), []);

  return (
    <div className="relative isolate overflow-hidden rounded-[20px] border border-slate-200" role="region" aria-label="Map of sample roadworks in Bengaluru">
      <MapContainer center={center} zoom={12} minZoom={10} scrollWheelZoom={false} className="civic-map h-[280px] sm:h-[340px]">
        <FitRoadworkBounds works={works} />
        <LayersControl position="topright">
          {mapKey && (
            <>
              <LayersControl.BaseLayer checked name="Voyager">
                <TileLayer url={hosts + '/rastertiles/voyager/{z}/{x}/{y}{r}.png' + query} attribution={cartoAttribution} maxNativeZoom={18} eventHandlers={tileEvents} />
              </LayersControl.BaseLayer>
              <LayersControl.BaseLayer name="Positron">
                <TileLayer url={hosts + '/light_all/{z}/{x}/{y}{r}.png' + query} attribution={cartoAttribution} maxNativeZoom={18} eventHandlers={tileEvents} />
              </LayersControl.BaseLayer>
            </>
          )}
          <LayersControl.BaseLayer checked={!mapKey} name="OpenStreetMap">
            <TileLayer url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" attribution={osmAttribution} maxNativeZoom={19} className="civic-map-osm" eventHandlers={tileEvents} />
          </LayersControl.BaseLayer>
          <LayersControl.Overlay checked name="Roadwork markers">
            <RoadMarkers works={works} />
          </LayersControl.Overlay>
        </LayersControl>
      </MapContainer>
      {tilesAvailable === false && <p role="status" className="frosted-chrome pointer-events-none absolute bottom-8 left-2 z-[500] rounded-full px-3 py-1.5 text-xs font-semibold text-slate-700">Map tiles unavailable</p>}
    </div>
  );
}

function FitRoadworkBounds({ works }) {
  const map = useMap();
  useEffect(() => {
    map.fitBounds(works.map(({ position }) => position), { padding: [30, 34], maxZoom: 12, animate: false });
  }, [map, works]);
  return null;
}

function RoadMarkers({ works }) {
  return (
    <LayerGroup>
      {works.map(({ title, position, status, urgent }) => (
        <Marker key={title} position={position} icon={urgent ? pins.urgent : pins.scheduled} title={title} alt={title}>
          <Popup>
            <div className="space-y-2">
              <h3 className="pr-1 text-sm font-bold">{title}</h3>
              <p className="font-mono text-[11px] text-slate-600">{position.map((value) => value.toFixed(4)).join(', ')}</p>
              <StatusBadge status={status} />
            </div>
          </Popup>
        </Marker>
      ))}
    </LayerGroup>
  );
}
