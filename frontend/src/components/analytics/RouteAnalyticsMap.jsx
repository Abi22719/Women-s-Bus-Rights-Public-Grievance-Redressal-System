import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Flame, Layers, MapPin, Route, ShieldCheck } from 'lucide-react';
import { Alert, Button, Card } from '../ui';
import { useTranslation } from '../../i18n/useTranslation';

const TN_CENTER = [11.1271, 78.6569];

export function RouteAnalyticsMap({ mapData, onSelectDistrict }) {
  const { t } = useTranslation();
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const overlayLayerRef = useRef(null);

  const [showHeatmap, setShowHeatmap] = useState(true);
  const [showDistricts, setShowDistricts] = useState(true);
  const [showStops, setShowStops] = useState(true);

  const aggregatedLocations = mapData?.aggregated_locations || [];
  const districtDist = mapData?.district_distribution || [];
  const frequentStops = mapData?.frequent_bus_stops || [];
  const heatmapPoints = mapData?.heatmap_points || [];
  const routePatterns = mapData?.route_patterns || [];

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;

    try {
      const map = L.map(containerRef.current, {
        center: TN_CENTER,
        zoom: 7,
        zoomControl: true,
        scrollWheelZoom: false,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 18,
      }).addTo(map);

      overlayLayerRef.current = L.layerGroup().addTo(map);
      mapRef.current = map;
    } catch {
      // Safe fallback in headless unit test environments
    }

    return () => {
      if (mapRef.current) {
        try {
          mapRef.current.remove();
        } catch {
          // Safe cleanup in headless DOM environments
        }
        mapRef.current = null;
        overlayLayerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const layer = overlayLayerRef.current;
    if (!map || !layer) return;

    try {
      layer.clearLayers();
      const bounds = [];

      // 1. Anonymized Heatmap Intensity Overlay (concentric smooth density rings, rounded centroids only)
      if (showHeatmap && heatmapPoints.length > 0) {
        heatmapPoints.forEach(([lat, lng, weight]) => {
          if (lat == null || lng == null) return;
          const w = Math.max(0.25, Math.min(1, Number(weight) || 0.4));
          L.circleMarker([lat, lng], {
            radius: Math.round(18 + w * 26),
            color: 'transparent',
            fillColor: w >= 0.7 ? '#dc2626' : '#f59e0b',
            fillOpacity: 0.22 + w * 0.22,
            interactive: false,
          }).addTo(layer);
          L.circleMarker([lat, lng], {
            radius: Math.round(9 + w * 12),
            color: 'transparent',
            fillColor: w >= 0.7 ? '#b91c1c' : '#d97706',
            fillOpacity: 0.35 + w * 0.25,
            interactive: false,
          }).addTo(layer);
          bounds.push([lat, lng]);
        });
      }

      // 2. District-Level Complaint Distribution Circles
      if (showDistricts) {
        districtDist.forEach((d) => {
          if (d.lat == null || d.lng == null) return;
          const radius = Math.min(26, Math.max(8, 7 + Number(d.count || 0) * 1.8));
          const marker = L.circleMarker([d.lat, d.lng], {
            radius,
            color: '#0d4630',
            weight: 2,
            fillColor: '#1b5e3a',
            fillOpacity: 0.55,
          }).addTo(layer);
          marker.bindPopup(
            `<strong>${d.district}</strong><br/>Complaints: ${d.count}<br/>Resolved: ${d.resolved_count}`
          );
          marker.on('click', () => onSelectDistrict?.(d.district));
          bounds.push([d.lat, d.lng]);
        });
      }

      // 3. Frequently Reported Bus-Stop Areas & Aggregated Localities
      if (showStops) {
        frequentStops.forEach((st) => {
          if (st.lat == null || st.lng == null) return;
          const marker = L.circleMarker([st.lat, st.lng], {
            radius: 7,
            color: '#7c2d12',
            weight: 1.5,
            fillColor: '#ea580c',
            fillOpacity: 0.88,
          }).addTo(layer);
          marker.bindPopup(
            `<strong>${st.boarding_stop}</strong> (${st.district})<br/>Reports: ${st.count}<br/>Routes: ${(st.routes || []).join(', ')}`
          );
          bounds.push([st.lat, st.lng]);
        });

        aggregatedLocations.forEach((loc) => {
          if (loc.lat == null || loc.lng == null) return;
          bounds.push([loc.lat, loc.lng]);
        });
      }

      if (bounds.length === 1) {
        map.setView(bounds[0], 11);
      } else if (bounds.length > 1) {
        map.fitBounds(bounds, { padding: [28, 28], maxZoom: 12 });
      }
    } catch {
      // Safe fallback in headless jsdom environments without SVG/Canvas geometry
    }
  }, [aggregatedLocations, districtDist, frequentStops, heatmapPoints, showHeatmap, showDistricts, showStops, onSelectDistrict]);

  return (
    <Card
      title={
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
          <MapPin size={18} aria-hidden="true" />
          <span>{t('analyticsPage.mapTitle')}</span>
        </span>
      }
      subtitle={t('analyticsPage.mapSubtitle')}
      headerActions={
        <div className="cluster" style={{ gap: '0.4rem' }}>
          <Button
            type="button"
            size="sm"
            variant={showHeatmap ? 'primary' : 'secondary'}
            onClick={() => setShowHeatmap((p) => !p)}
          >
            <Flame size={14} aria-hidden="true" />
            <span>{t('analyticsPage.layerHeatmap')}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={showDistricts ? 'primary' : 'secondary'}
            onClick={() => setShowDistricts((p) => !p)}
          >
            <Layers size={14} aria-hidden="true" />
            <span>{t('analyticsPage.layerDistricts')}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={showStops ? 'primary' : 'secondary'}
            onClick={() => setShowStops((p) => !p)}
          >
            <MapPin size={14} aria-hidden="true" />
            <span>{t('analyticsPage.layerStops')}</span>
          </Button>
        </div>
      }
    >
      <div className="stack-md">
        <div
          ref={containerRef}
          className="anl-map-canvas"
          role="region"
          aria-label={t('analyticsPage.mapTitle')}
        />

        {routePatterns.length > 0 && (
          <div>
            <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: 'var(--text-sm)', marginBottom: '0.5rem' }}>
              <Route size={15} aria-hidden="true" />
              <span>{t('analyticsPage.routePatternsTitle')}</span>
            </strong>
            <div className="anl-route-pattern-grid">
              {routePatterns.slice(0, 6).map((rp) => (
                <div key={rp.route_number} className="anl-route-chip">
                  <div className="cluster" style={{ justifyContent: 'space-between' }}>
                    <strong>{t('complaints.routeLabel')} {rp.route_number}</strong>
                    <span className="off-tag">{rp.count}</span>
                  </div>
                  <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)', marginTop: '0.2rem' }}>
                    {(rp.districts || []).join(', ')}
                    {rp.top_stops?.length
                      ? ` • ${rp.top_stops.slice(0, 2).map((s) => `${s.stop} (${s.count})`).join(', ')}`
                      : ''}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <Alert variant="info">
          <span style={{ display: 'inline-flex', alignItems: 'flex-start', gap: '0.45rem', fontSize: 'var(--text-xs)' }}>
            <ShieldCheck size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
            <span>{t('analyticsPage.privacyBanner')}</span>
          </span>
        </Alert>
      </div>
    </Card>
  );
}
