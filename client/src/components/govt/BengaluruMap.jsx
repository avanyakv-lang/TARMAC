import { memo, useEffect } from 'react';
import { Circle, GeoJSON, MapContainer, Marker, TileLayer, useMap } from 'react-leaflet';
import { divIcon } from 'leaflet';
import { useReducedMotion } from 'framer-motion';
import { useTheme } from '../../context/ThemeContext.jsx';
import { clusterName } from './govtApi.js';

const colors = { high: '#e11d48', medium: '#b45309', low: '#047857' };
const center = [12.97, 77.60];
const wardStyle = { color: '#5275aa', weight: 1, fillColor: '#60a5fa', fillOpacity: 0.12 };
const zoneStyle = { color: '#7c3aed', weight: 2, fillColor: '#c084fc', fillOpacity: 0.28, dashArray: '5 4' };
const key = import.meta.env.VITE_CARTO_MAP_KEY?.trim();
const osmTiles = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const cartoTiles = (style) => 'https://{s}.basemaps.cartocdn.com/rastertiles/' + style + '/{z}/{x}/{y}{r}.png?key=' + encodeURIComponent(key);
const darkWardStyle = { ...wardStyle, color: '#638dc8', fillColor: '#3b82f6', fillOpacity: 0.15 };
const darkZoneStyle = { ...zoneStyle, color: '#c4a5fd', fillColor: '#a78bfa', fillOpacity: 0.28 };
const osm = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

function tooltip(lines) {
  const element = document.createElement('div');
  lines.filter(Boolean).forEach((line, index) => {
    const row = document.createElement(index === 0 ? 'strong' : 'div');
    row.textContent = line;
    element.append(row);
  });
  return element;
}

function bindWard({ properties: p }, layer) {
  layer.bindTooltip(() => tooltip(['Ward ' + p.ward_no + ' · ' + p.ward_name, p.corporation ? 'Bengaluru ' + p.corporation : p.zone || p.assembly_constituency]), { sticky: true, className: 'govt-map-tooltip' });
}
function bindZone({ properties: p }, layer) {
  layer.bindTooltip(() => tooltip([p.agency, p.work_type, p.scheduled_date]), { sticky: true, className: 'govt-map-tooltip' });
}

const WardLayer = memo(function WardLayer({ data, dark }) {
  return <GeoJSON data={data} style={dark ? darkWardStyle : wardStyle} onEachFeature={bindWard} />;
});
const ZoneLayer = memo(function ZoneLayer({ data, dark }) {
  return <GeoJSON data={data} style={dark ? darkZoneStyle : zoneStyle} onEachFeature={bindZone} />;
});

function FlyTo({ focus }) {
  const map = useMap();
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!focus) return;
    const position = [focus.lat, focus.lng];
    if (reduced) map.setView(position, 16);
    else map.flyTo(position, 16, { duration: 0.65 });
  }, [map, focus, reduced]);
  return null;
}

const ClusterLayer = memo(function ClusterLayer({ clusters, onSelect }) {
  return clusters.map((cluster) => {
    const { id, center_lat, center_lng, priority, sla_escalated, upvote_count } = cluster;
    const point = [center_lat, center_lng];
    const label = clusterName(cluster);
    const count = Number(upvote_count) || 0;
    const color = colors[priority] ?? colors.low;
    const icon = divIcon({
      className: 'govt-cluster-pin',
      html: '<span class="govt-pin-dot ' + (priority === 'high' || sla_escalated ? 'govt-pin-pulse' : '')
        + '" style="--pin:' + color + '"></span><span class="govt-pin-count">' + count + '</span>',
      iconSize: [48, 26], iconAnchor: [12, 13],
    });
    const events = { click: () => onSelect(cluster) };
    return <ClusterPair key={id} {...{ point, color, label, icon, events }} />;
  });
});
function ClusterPair({ point, color, label, icon, events }) {
  return <>
    <Circle center={point} radius={40} pathOptions={{ color, weight: 2, fillOpacity: 0.22 }} eventHandlers={events} />
    <Marker position={point} icon={icon} title={label} alt={label} eventHandlers={events} />
  </>;
}

export function BengaluruMap({ layers, setLayers, wards, zones, clusters, onSelect, focus }) {
  const { theme } = useTheme();
  const dark = theme === 'dark';
  const tileUrl = key ? cartoTiles(dark ? 'dark_all' : 'voyager') : osmTiles;
  return <div className="relative isolate overflow-hidden rounded-[20px] border border-slate-200">
    <MapContainer center={center} zoom={11} preferCanvas={true} scrollWheelZoom={false} className={key ? "civic-map h-[420px]" : "civic-map civic-map--osm h-[420px]"} aria-label="Bengaluru road operations map">
      <TileLayer url={tileUrl} attribution={key ? osm + ' · CARTO' : osm} />
      {layers.ward !== 'off' && wards && <WardLayer key={layers.ward} data={wards} dark={dark} />}
      {layers.zones && zones && <ZoneLayer key={zones.features.map(({ id }) => id).join(',')} data={zones} dark={dark} />}
      {layers.clusters && <ClusterLayer clusters={clusters} onSelect={onSelect} />}
      <FlyTo focus={focus} />
    </MapContainer>
    <details className="frosted-chrome absolute right-3 top-3 z-[600] max-w-[calc(100%-4rem)] rounded-2xl px-3 py-2 text-xs text-slate-700" open>
      <summary className="cursor-pointer font-bold text-ink">Map layers</summary>
      <div className="mt-2 grid gap-2">
        <select aria-label="Ward boundaries" value={layers.ward} onChange={(event) => setLayers({ ...layers, ward: event.target.value })} className="rounded-lg border border-slate-200 bg-white p-1.5 font-semibold">
          <option value="gba">GBA 369 Wards</option><option value="bbmp">BBMP 225 Wards</option><option value="off">Off</option>
        </select>
        <label><input type="checkbox" checked={layers.clusters} onChange={(event) => setLayers({ ...layers, clusters: event.target.checked })} /> 40m Damage Clusters</label>
        <label><input type="checkbox" checked={layers.zones} onChange={(event) => setLayers({ ...layers, zones: event.target.checked })} /> BWSSB / BESCOM Dig-Once Zones</label>
      </div>
    </details>
  </div>;
}
