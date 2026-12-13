import { apiClient } from './apiClient';

export const FALLBACK_TN_DISTRICTS = [
  'Ariyalur',
  'Chengalpattu',
  'Chennai',
  'Coimbatore',
  'Cuddalore',
  'Dharmapuri',
  'Dindigul',
  'Erode',
  'Kallakurichi',
  'Kancheepuram',
  'Kanyakumari',
  'Karur',
  'Krishnagiri',
  'Madurai',
  'Mayiladuthurai',
  'Nagapattinam',
  'Namakkal',
  'Nilgiris',
  'Perambalur',
  'Pudukkottai',
  'Ramanathapuram',
  'Ranipet',
  'Salem',
  'Sivaganga',
  'Tenkasi',
  'Thanjavur',
  'Theni',
  'Thoothukudi',
  'Tiruchirappalli',
  'Tirunelveli',
  'Tirupathur',
  'Tiruppur',
  'Tiruvallur',
  'Tiruvannamalai',
  'Tiruvarur',
  'Vellore',
  'Viluppuram',
  'Virudhunagar',
];

export const locationService = {
  getDistricts: () => apiClient.get('/locations/districts'),
  getReferenceBusStops: (params = {}) => {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== '' && v !== null && v !== undefined)
    );
    const qs = new URLSearchParams(clean).toString();
    return apiClient.get(`/locations/bus-stops${qs ? `?${qs}` : ''}`);
  },
  searchLocations: async (query, district = '') => {
    const results = [];
    // 1. Local reference bus-stop lookup
    try {
      const localRes = await locationService.getReferenceBusStops({ q: query, district });
      const stops = localRes?.data?.bus_stops || [];
      stops.forEach((s) => {
        results.push({
          id: `stop-${s.id}`,
          label: `${s.stop_name} (${s.town_area}, ${s.district})`,
          stop_name: s.stop_name,
          town_area: s.town_area,
          district: s.district,
          latitude: s.latitude,
          longitude: s.longitude,
          kind: 'bus_stop',
        });
      });
    } catch {
      // Continue to Nominatim search if backend stops unavailable
    }

    // 2. OpenStreetMap Nominatim search when query >= 3 chars
    if (query && query.trim().length >= 3 && typeof fetch !== 'undefined') {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        const searchTerm = district ? `${query.trim()}, ${district}, Tamil Nadu, India` : `${query.trim()}, Tamil Nadu, India`;
        const osmRes = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=in&q=${encodeURIComponent(searchTerm)}`,
          { signal: controller.signal, headers: { Accept: 'application/json' } }
        );
        clearTimeout(timer);
        if (osmRes.ok) {
          const osmList = await osmRes.json();
          if (Array.isArray(osmList)) {
            osmList.forEach((item, idx) => {
              results.push({
                id: `osm-${item.place_id || idx}`,
                label: item.display_name,
                town_area: item.name || query.trim(),
                district: district || '',
                latitude: Number(item.lat),
                longitude: Number(item.lon),
                kind: 'osm',
              });
            });
          }
        }
      } catch {
        // Offline or network blocked; local reference stops remain available
      }
    }

    return results;
  },
};
