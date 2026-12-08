// Leaflet + OpenStreetMap map used by the City Officer dashboard and the
// public report form. Lot volume = green circles sized by weight; citizen
// reports = red pins (open) or muted pins (action taken); a picked point = ink pin.
import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface MapCell { lat: number; lng: number; lots: number; kg: number }
export interface MapReport { id: string; lat: number; lng: number; open: boolean; label: string }
export interface MapPoint { lat: number; lng: number }

interface Props {
  cells?: MapCell[];
  reports?: MapReport[];
  picked?: MapPoint | null;
  onPick?: (p: MapPoint) => void;
  onReportClick?: (id: string) => void;
  center?: MapPoint;
  zoom?: number;
  height?: number;
  /** Zoom to fit the circles and pins the first time they arrive. */
  fitData?: boolean;
  label: string;
}

const DELHI: MapPoint = { lat: 28.66, lng: 77.25 };

const pin = (cls: string) =>
  L.divIcon({ className: `map-pin ${cls}`, html: '<span></span>', iconSize: [22, 22], iconAnchor: [11, 22] });

export function CityMap({ cells = [], reports = [], picked, onPick, onReportClick, center = DELHI, zoom = 12, height = 420, fitData = false, label }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const fitted = useRef(false);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const reportRef = useRef(onReportClick);
  reportRef.current = onReportClick;

  useEffect(() => {
    if (!el.current) return;
    const m = L.map(el.current, { center: [center.lat, center.lng], zoom, scrollWheelZoom: false });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(m);
    m.on('click', (e: L.LeafletMouseEvent) => pickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    fitted.current = false;
    return () => {
      m.remove();
      map.current = null;
    };
    // The map is created once; centre/zoom changes are applied below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    map.current?.setView([center.lat, center.lng], zoom);
  }, [center.lat, center.lng, zoom]);

  useEffect(() => {
    const g = layer.current;
    if (!g) return;
    g.clearLayers();
    const maxKg = Math.max(1, ...cells.map((c) => c.kg));
    for (const c of cells) {
      L.circleMarker([c.lat, c.lng], {
        radius: 6 + 22 * Math.sqrt(c.kg / maxKg),
        color: '#27500a', weight: 2, fillColor: '#27500a', fillOpacity: 0.35,
      })
        .bindTooltip(`${c.lots} lots · ${c.kg} kg`)
        .addTo(g);
    }
    for (const r of reports) {
      L.marker([r.lat, r.lng], { icon: pin(r.open ? 'map-pin-red' : 'map-pin-muted'), title: r.label, keyboard: true })
        .on('click', () => reportRef.current?.(r.id))
        .bindTooltip(r.label)
        .addTo(g);
    }
    if (picked) L.marker([picked.lat, picked.lng], { icon: pin('map-pin-ink'), title: label }).addTo(g);

    const pts: [number, number][] = [...cells, ...reports].map((p) => [p.lat, p.lng]);
    if (fitData && !fitted.current && pts.length > 1 && map.current) {
      fitted.current = true;
      const m = map.current;
      // Wait a frame so the container has its final size before fitting.
      requestAnimationFrame(() => {
        m.invalidateSize();
        m.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 15 });
      });
    }
  }, [cells, reports, picked, label, fitData]);

  return <div ref={el} className="city-map" style={{ height }} role="region" aria-label={label} />;
}
