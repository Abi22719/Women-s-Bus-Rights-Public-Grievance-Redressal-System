import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { ToastProvider } from '../context/ToastContext';
import { LocationSelector } from '../components/location/LocationSelector';
import { useState } from 'react';

function LocationHarness() {
  const [state, setState] = useState({
    district: '',
    town_area: '',
    boarding_stop: '',
    latitude: null,
    longitude: null,
    location_source: 'manual',
    location_consent: false,
  });

  const onChangeField = (field) => (e) => {
    const val = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setState((prev) => ({ ...prev, [field]: val }));
  };

  return (
    <AccessibilityProvider>
      <ToastProvider>
        <MemoryRouter>
          <LocationSelector
            district={state.district}
            townArea={state.town_area}
            boardingStop={state.boarding_stop}
            latitude={state.latitude}
            longitude={state.longitude}
            locationSource={state.location_source}
            locationConsent={state.location_consent}
            onChangeField={onChangeField}
            onSelectCoordinates={(loc) =>
              setState((prev) => ({
                ...prev,
                latitude: loc.latitude,
                longitude: loc.longitude,
                location_source: loc.location_source || 'manual',
                location_consent: loc.location_consent ?? true,
                district: loc.district || prev.district,
                town_area: loc.town_area || prev.town_area,
                boarding_stop: loc.boarding_stop || prev.boarding_stop,
              }))
            }
            onClearCoordinates={() =>
              setState((prev) => ({ ...prev, latitude: null, longitude: null, location_source: 'manual' }))
            }
          />
        </MemoryRouter>
      </ToastProvider>
    </AccessibilityProvider>
  );
}

describe('Module 7: GPS & Bus-Stop Location Selector', () => {
  beforeEach(() => {
    localStorage.clear();
    global.fetch = vi.fn((url) => {
      if (String(url).includes('/locations/districts')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () => Promise.resolve({ success: true, data: { districts: ['Chennai', 'Madurai'] } }),
        });
      }
      if (String(url).includes('/locations/bus-stops')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                bus_stops: [
                  {
                    id: 1,
                    stop_name: 'Guindy Race Course',
                    town_area: 'Guindy',
                    district: 'Chennai',
                    latitude: 13.0067,
                    longitude: 80.2206,
                    verification_status: 'reference_only_unverified',
                  },
                ],
              },
            }),
        });
      }
      return Promise.resolve({ ok: true, headers: { get: () => 'application/json' }, json: () => Promise.resolve([]) });
    });
  });

  it('requires user consent before accessing GPS and detects approximate coordinates when consented', async () => {
    const getCurrentPosition = vi.fn((success) =>
      success({ coords: { latitude: 13.006789, longitude: 80.220612 } })
    );
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: { getCurrentPosition },
    });

    render(<LocationHarness />);

    expect(
      screen.getByText(/Self-reported bus-stop names do not imply official transport-authority verification\./i)
    ).toBeInTheDocument();

    // Clicking GPS before consent does NOT call navigator.geolocation
    fireEvent.click(screen.getByRole('button', { name: /Detect My Location \(GPS\)/i }));
    expect(getCurrentPosition).not.toHaveBeenCalled();
    expect(screen.getByText(/Please check the location consent box above/i)).toBeInTheDocument();

    // Grant consent and retry GPS
    fireEvent.click(screen.getByLabelText(/I consent to share approximate incident coordinates/i));
    fireEvent.click(screen.getByRole('button', { name: /Detect My Location \(GPS\)/i }));

    expect(getCurrentPosition).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/13\.0068, 80\.2206/)).toBeInTheDocument();
    expect(screen.getByText(/Location: GPS/i)).toBeInTheDocument();
  });

  it('provides manual search and reference bus-stop fallback when GPS is denied', async () => {
    Object.defineProperty(navigator, 'geolocation', {
      configurable: true,
      value: {
        getCurrentPosition: (_ok, err) => err({ code: 1 }),
      },
    });

    render(<LocationHarness />);

    fireEvent.click(screen.getByLabelText(/I consent to share approximate incident coordinates/i));
    fireEvent.click(screen.getByRole('button', { name: /Detect My Location \(GPS\)/i }));
    expect(await screen.findByText(/Location permission was denied\./i)).toBeInTheDocument();

    // Search manually and pick reference bus stop
    fireEvent.change(screen.getByLabelText(/Search Location or Bus Stop/i), { target: { value: 'Guindy' } });
    fireEvent.click(screen.getByRole('button', { name: /Search Map/i }));

    const resultBtn = await screen.findByRole('button', { name: /Guindy Race Course \(Guindy, Chennai\)/i });
    fireEvent.click(resultBtn);

    await waitFor(() => {
      expect(screen.getByLabelText(/^District/i)).toHaveValue('Chennai');
      expect(screen.getByLabelText(/Town or Area/i)).toHaveValue('Guindy');
      expect(screen.getByLabelText(/Boarding \/ Incident Bus Stop/i)).toHaveValue('Guindy Race Course');
      expect(screen.getByText(/Location: Manual Selection/i)).toBeInTheDocument();
    });
  });
});
