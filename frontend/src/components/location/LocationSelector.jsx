import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { LocateFixed, MapPin, Navigation, Search, ShieldCheck, X } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { FALLBACK_TN_DISTRICTS, locationService } from '../../services/locationService';
import { Alert, Button, Dropdown, Input, StatusBadge } from '../ui';
import './LocationSelector.css';

const DEFAULT_CENTER = [13.0827, 80.2707]; // Chennai, Tamil Nadu

export function LocationSelector({
  district,
  townArea,
  boardingStop,
  latitude,
  longitude,
  locationSource,
  locationConsent,
  errors = {},
  onChangeField,
  onSelectCoordinates,
  onClearCoordinates,
  onDistrictsLoaded,
  searchQueryOverride,
  onSearchQueryChange,
}) {
  const { t } = useTranslation();
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const userMarkerRef = useRef(null);
  const stopsLayerRef = useRef(null);

  const [districts, setDistricts] = useState(FALLBACK_TN_DISTRICTS);
  const [nearbyStops, setNearbyStops] = useState([]);
  const [internalSearchQuery, setInternalSearchQuery] = useState('');
  const searchQuery = searchQueryOverride !== undefined ? searchQueryOverride : internalSearchQuery;
  const setSearchQuery = onSearchQueryChange || setInternalSearchQuery;
  const [searchResults, setSearchResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsStatusMsg, setGpsStatusMsg] = useState('');
  const [gpsErrorMsg, setGpsErrorMsg] = useState('');

  // Load Tamil Nadu districts list
  useEffect(() => {
    let active = true;
    locationService
      .getDistricts()
      .then((res) => {
        if (active && res?.data?.districts?.length) {
          setDistricts(res.data.districts);
          onDistrictsLoaded?.(res.data.districts);
        }
      })
      .catch(() => {
        // Retain fallback list
      });
    return () => {
      active = false;
    };
  }, [onDistrictsLoaded]);

  // Load nearby reference bus stops whenever district or coordinates change
  useEffect(() => {
    let active = true;
    locationService
      .getReferenceBusStops({
        district: district || undefined,
        lat: latitude ?? undefined,
        lng: longitude ?? undefined,
      })
      .then((res) => {
        if (active && res?.data?.bus_stops) {
          setNearbyStops(res.data.bus_stops);
        }
      })
      .catch(() => {
        if (active) setNearbyStops([]);
      });
    return () => {
      active = false;
    };
  }, [district, latitude, longitude]);

  // Initialize Leaflet + OpenStreetMap map once
  useEffect(() => {
    const container = mapContainerRef.current;
    if (!container || mapInstanceRef.current) return undefined;

    let map;
    try {
      const initialCoords =
        latitude != null && longitude != null ? [Number(latitude), Number(longitude)] : DEFAULT_CENTER;
      map = L.map(container, {
        center: initialCoords,
        zoom: latitude != null ? 14 : 11,
        zoomControl: true,
      });

      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap contributors',
        maxZoom: 19,
      }).addTo(map);

      stopsLayerRef.current = L.layerGroup().addTo(map);

      map.on('click', (e) => {
        const lat = Number(e.latlng.lat.toFixed(5));
        const lng = Number(e.latlng.lng.toFixed(5));
        onSelectCoordinates({
          latitude: lat,
          longitude: lng,
          location_source: 'manual',
          location_consent: true,
        });
      });

      mapInstanceRef.current = map;
    } catch {
      // Safe fallback in environments without full canvas/layout (e.g. jsdom)
    }

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
        userMarkerRef.current = null;
        stopsLayerRef.current = null;
      }
    };
  }, []);

  // Sync user-selected draggable marker with coordinates
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    if (latitude != null && longitude != null) {
      const pos = [Number(latitude), Number(longitude)];
      if (!userMarkerRef.current) {
        const pinIcon = L.divIcon({
          className: '',
          html: '<div class="wbr-pin-selected"></div>',
          iconSize: [24, 24],
          iconAnchor: [12, 24],
        });
        const marker = L.marker(pos, { draggable: true, icon: pinIcon }).addTo(map);
        marker.on('dragend', () => {
          const ll = marker.getLatLng();
          onSelectCoordinates({
            latitude: Number(ll.lat.toFixed(5)),
            longitude: Number(ll.lng.toFixed(5)),
            location_source: 'manual',
            location_consent: true,
          });
        });
        userMarkerRef.current = marker;
      } else {
        userMarkerRef.current.setLatLng(pos);
      }
      map.setView(pos, Math.max(map.getZoom(), 14));
    } else if (userMarkerRef.current) {
      map.removeLayer(userMarkerRef.current);
      userMarkerRef.current = null;
    }
  }, [latitude, longitude]);

  // Render nearby mapped reference bus stops on map
  useEffect(() => {
    const layer = stopsLayerRef.current;
    if (!layer) return;
    layer.clearLayers();

    nearbyStops.forEach((stop) => {
      try {
        const stopIcon = L.divIcon({
          className: '',
          html: '<div class="wbr-pin-bus-stop"></div>',
          iconSize: [14, 14],
          iconAnchor: [7, 7],
        });
        const m = L.marker([stop.latitude, stop.longitude], { icon: stopIcon });
        m.bindPopup(`<strong>${stop.stop_name}</strong><br/>${stop.town_area}, ${stop.district}`);
        m.on('click', () => handlePickReferenceStop(stop));
        m.addTo(layer);
      } catch {
        // Ignore in headless test environment
      }
    });
  }, [nearbyStops]);

  const handleRequestGps = () => {
    setGpsErrorMsg('');
    setGpsStatusMsg('');

    if (!locationConsent) {
      setGpsErrorMsg(t('location.consentRequiredForGps'));
      return;
    }

    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGpsErrorMsg(t('location.gpsUnsupported'));
      return;
    }

    setGpsLoading(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setGpsLoading(false);
        // Approximate coordinates (4 decimal places ~11m accuracy)
        const approxLat = Number(position.coords.latitude.toFixed(4));
        const approxLng = Number(position.coords.longitude.toFixed(4));
        onSelectCoordinates({
          latitude: approxLat,
          longitude: approxLng,
          location_source: 'gps',
          location_consent: true,
        });
        setGpsStatusMsg(t('location.gpsSuccess'));
      },
      (err) => {
        setGpsLoading(false);
        if (err && err.code === 1) {
          setGpsErrorMsg(t('location.gpsDenied'));
        } else {
          setGpsErrorMsg(t('location.gpsUnavailable'));
        }
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 }
    );
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const list = await locationService.searchLocations(searchQuery, district);
      setSearchResults(list);
    } finally {
      setSearching(false);
    }
  };

  const handlePickSearchResult = (item) => {
    onSelectCoordinates({
      latitude: Number(Number(item.latitude).toFixed(5)),
      longitude: Number(Number(item.longitude).toFixed(5)),
      location_source: 'manual',
      location_consent: true,
      district: item.district || district,
      town_area: item.town_area || townArea,
      boarding_stop: item.stop_name || boardingStop,
    });
    setSearchResults([]);
  };

  const handlePickReferenceStop = (stop) => {
    onSelectCoordinates({
      latitude: stop.latitude,
      longitude: stop.longitude,
      location_source: 'manual',
      location_consent: true,
      district: stop.district,
      town_area: stop.town_area,
      boarding_stop: stop.stop_name,
    });
  };

  const districtOptions = districts.map((d) => ({ value: d, label: d }));
  const hasCoords = latitude != null && longitude != null;

  const districtField = (
    <Dropdown
      label={t('complaints.wizard.districtRequiredLabel')}
      name="district"
      value={district}
      onChange={onChangeField('district')}
      options={districtOptions}
      error={errors.district}
      required
    />
  );

  const townAreaField = (
    <Input
      label={t('complaints.wizard.townAreaLabel')}
      name="town_area"
      value={townArea}
      onChange={onChangeField('town_area')}
      placeholder={t('complaints.wizard.townAreaPlaceholder')}
      error={errors.town_area}
      required
    />
  );

  const stopField = (
    <Input
      label={t('complaints.stopLabel')}
      name="boarding_stop"
      value={boardingStop}
      onChange={onChangeField('boarding_stop')}
      placeholder={t('complaints.stopPlaceholder')}
      helperText={t('location.unverifiedStopNotice')}
      error={errors.boarding_stop}
      required
    />
  );

  return (
    <div className="loc-selector">
      {/* District, Town, and Bus-Stop Inputs (manual / AI Voice Assistant populated) */}
      <div className="grid-2">
        {districtField}
        {townAreaField}
      </div>

      {stopField}

      {/* Explicit Consent & GPS Detection */}
      <div className="loc-consent-box">
        <div className="cluster" style={{ gap: '6px' }}>
          <ShieldCheck size={18} color="var(--color-primary)" aria-hidden="true" />
          <strong style={{ fontSize: 'var(--text-sm)', color: 'var(--color-primary)' }}>
            {t('location.consentHeading')}
          </strong>
        </div>

        <label className="auth-checkbox">
          <input
            type="checkbox"
            checked={locationConsent}
            onChange={onChangeField('location_consent')}
          />
          <span>{t('location.consentCheckboxLabel')}</span>
        </label>

        <div className="loc-gps-row">
          <Button
            type="button"
            variant="primary"
            size="sm"
            leftIcon={<LocateFixed size={16} />}
            loading={gpsLoading}
            onClick={handleRequestGps}
          >
            {t('location.detectGpsBtn')}
          </Button>
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)' }}>
            {t('location.manualFallbackHint')}
          </span>
        </div>

        {gpsStatusMsg && (
          <Alert variant="success" title={t('location.gpsSuccessTitle')}>
            {gpsStatusMsg}
          </Alert>
        )}
        {gpsErrorMsg && (
          <Alert variant="warning" title={t('location.gpsNoticeTitle')}>
            {gpsErrorMsg}
          </Alert>
        )}
      </div>

      {/* Manual Location Search */}
      <div className="loc-search-bar">
        <div className="loc-search-input">
          <Input
            label={t('location.searchLabel')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t('location.searchPlaceholder')}
          />
        </div>
        <Button
          type="button"
          variant="secondary"
          leftIcon={<Search size={16} />}
          onClick={handleSearch}
          loading={searching}
        >
          {t('location.searchBtn')}
        </Button>
      </div>

      {searchResults.length > 0 && (
        <ul className="loc-results-list" aria-label={t('location.searchResultsLabel')}>
          {searchResults.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="loc-result-btn"
                onClick={() => handlePickSearchResult(item)}
              >
                <span>{item.label}</span>
                <Navigation size={15} color="var(--color-primary)" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Nearby Mapped Reference Bus Stops */}
      {nearbyStops.length > 0 && (
        <div className="stack-sm">
          <span style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--color-ink-secondary)' }}>
            {t('location.nearbyStopsHeading')}
          </span>
          <div className="loc-stops-strip">
            {nearbyStops.slice(0, 6).map((stop) => (
              <button
                key={stop.id}
                type="button"
                className="loc-stop-chip"
                onClick={() => handlePickReferenceStop(stop)}
              >
                <MapPin size={13} aria-hidden="true" />
                <span>
                  {stop.stop_name}
                  {stop.distance_km != null ? ` (${stop.distance_km} km)` : ''}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Interactive Full-Width Leaflet + OpenStreetMap Card */}
      <div className="loc-map-card">
        <div
          ref={mapContainerRef}
          className="loc-map-canvas"
          role="region"
          aria-label={t('location.mapAriaLabel')}
        />
        <div className="loc-map-footer">
          <div className="cluster">
            <StatusBadge
              status={hasCoords ? 'assigned' : 'submitted'}
              label={
                hasCoords
                  ? `${t('location.selectedSourcePrefix')} ${t(`location.sources.${locationSource}`)}`
                  : t('location.noPinSelected')
              }
            />
            {hasCoords && (
              <span>
                {Number(latitude).toFixed(4)}, {Number(longitude).toFixed(4)}
              </span>
            )}
          </div>
          <div className="cluster">
            <span>{t('location.dragHint')}</span>
            {hasCoords && (
              <button
                type="button"
                onClick={onClearCoordinates}
                style={{
                  border: 'none',
                  background: 'transparent',
                  cursor: 'pointer',
                  color: 'var(--color-danger)',
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '3px',
                }}
              >
                <X size={14} aria-hidden="true" />
                <span>{t('location.clearCoordsBtn')}</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
