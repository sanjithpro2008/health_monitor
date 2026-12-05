import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { TransferStatus } from '@/types';

/**
 * SIMULATED ambulance route. There is no GPS hardware in this prototype, so the positions below are
 * illustrative fixed points and the ambulance marker is moved along a straight line according to the
 * transfer status. It is labelled "SIMULATED" in the UI and must not be read as real tracking.
 */
const CLINIC: L.LatLngTuple = [10.9915, 77.0235];
const HOSPITAL: L.LatLngTuple = [11.0168, 76.9558];

const TRIP_SECONDS = 90; // simulated duration of the "On the Way" leg

function pointAt(p: number): L.LatLngTuple {
  return [CLINIC[0] + (HOSPITAL[0] - CLINIC[0]) * p, CLINIC[1] + (HOSPITAL[1] - CLINIC[1]) * p];
}

function baseProgress(status: TransferStatus): number {
  switch (status) {
    case 'assigned':
    case 'accepted':
      return 0;
    case 'picked_up':
      return 0.05;
    case 'on_the_way':
      return 0.05;
    default:
      return 1;
  }
}

export default function SimulatedAmbulanceMap({
  status,
  clinicName,
  hospitalName,
  ambulanceId,
}: {
  status: TransferStatus;
  clinicName: string;
  hospitalName: string;
  ambulanceId: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const [progress, setProgress] = useState(baseProgress(status));

  // Simulated movement: advance only while the status is "On the Way".
  useEffect(() => {
    const start = baseProgress(status);
    setProgress(start);
    if (status !== 'on_the_way') return;
    const t0 = Date.now();
    const id = setInterval(() => {
      const p = start + ((Date.now() - t0) / (TRIP_SECONDS * 1000)) * (0.95 - start);
      setProgress(Math.min(0.95, p));
    }, 1000);
    return () => clearInterval(id);
  }, [status]);

  // Build the map once.
  useEffect(() => {
    if (!container.current || map.current) return;
    const m = L.map(container.current, { scrollWheelZoom: false }).setView(pointAt(0.5), 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(m);
    L.polyline([CLINIC, HOSPITAL], { color: '#94a3b8', weight: 3, dashArray: '6 8' }).addTo(m);
    L.circleMarker(CLINIC, { radius: 8, color: '#12293f', fillColor: '#12293f', fillOpacity: 1 }).addTo(m).bindTooltip(clinicName);
    L.circleMarker(HOSPITAL, { radius: 8, color: '#0d9488', fillColor: '#0d9488', fillOpacity: 1 }).addTo(m).bindTooltip(hospitalName);
    marker.current = L.marker(pointAt(progress), {
      icon: L.divIcon({
        className: '',
        html: '<div style="background:#dc2626;color:#fff;font:600 11px sans-serif;padding:2px 6px;border-radius:9999px;white-space:nowrap;box-shadow:0 1px 4px rgba(0,0,0,.3)">SIM</div>',
        iconAnchor: [16, 10],
      }),
    })
      .addTo(m)
      .bindTooltip(`${ambulanceId} (simulated)`);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
      marker.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    marker.current?.setLatLng(pointAt(progress));
  }, [progress]);

  return (
    <div>
      <div className="mb-2 flex items-center gap-2 text-xs">
        <span className="rounded-full bg-amber-100 px-2 py-0.5 font-semibold text-amber-800 ring-1 ring-inset ring-amber-300">SIMULATED</span>
        <span className="text-slate-500">Illustrative route and movement only. This is not real GPS tracking.</span>
      </div>
      <div ref={container} className="h-64 w-full overflow-hidden rounded-lg border border-slate-200" />
    </div>
  );
}
