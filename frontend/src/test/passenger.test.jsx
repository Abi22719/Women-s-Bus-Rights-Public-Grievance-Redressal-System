import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { AppRoutes } from '../App';

function renderPassengerRoute(route) {
  localStorage.setItem(
    'wbr_auth_session',
    JSON.stringify({
      token: 'passenger-token',
      user: {
        id: 3,
        full_name: 'Ananya Krishnan',
        phone: '9840077889',
        email: 'citizen@womenbusrights.org',
        phone_verified: false,
        role: 'citizen',
      },
    })
  );
  return render(
    <AccessibilityProvider>
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[route]}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </AccessibilityProvider>
  );
}

describe('Module 5: Passenger Dashboard', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders overview stat cards, green sidebar links, quick actions, and recent complaints', async () => {
    global.fetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        json: () =>
          Promise.resolve({
            success: true,
            data: {
              stats: {
                total_complaints: 2,
                submitted_count: 0,
                under_review_count: 0,
                investigation_count: 1,
                resolved_count: 1,
              },
              recent_complaints: [
                {
                  id: 1,
                  tracking_code: 'WBR-2026-0001',
                  route_number: '21G',
                  district: 'Chennai',
                  incident_time: '2026-12-01T08:45:00',
                  category: 'free_bus_refusal',
                  status: 'investigation',
                  updated_at: '2026-12-02T09:30:00',
                },
              ],
            },
          }),
      })
    );

    renderPassengerRoute('/dashboard');

    expect(await screen.findByText(/Welcome, Ananya Krishnan/i)).toBeInTheDocument();
    expect(screen.queryByText(/Complete Mobile Number Verification/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send Verification OTP/i })).not.toBeInTheDocument();
    expect(screen.getByText('Total Complaints')).toBeInTheDocument();
    expect(screen.getByText('Submitted')).toBeInTheDocument();
    expect(screen.getByText('Under Review')).toBeInTheDocument();
    expect(screen.getAllByText('Investigation in Progress').length).toBeGreaterThan(0);
    expect(screen.getByText('Resolved')).toBeInTheDocument();

    // Sidebar navigation items
    expect(screen.getByRole('link', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My Complaints' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Notifications' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Voice Assistant' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'My Profile' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Help and Support' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Logout' })).toBeInTheDocument();

    // Quick actions
    expect(screen.getByRole('link', { name: /Register New Complaint/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Start Voice Complaint/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View Previous Complaints/i })).toBeInTheDocument();

    // Recent complaint row & View Details action
    expect(screen.getByText('WBR-2026-0001')).toBeInTheDocument();
    expect(screen.getByText('Chennai')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /View Details/i })).toHaveAttribute(
      'href',
      '/dashboard/complaints/WBR-2026-0001'
    );
  });

  it('renders empty-state illustration when passenger has zero complaints', async () => {
    global.fetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        json: () =>
          Promise.resolve({
            success: true,
            data: {
              stats: {
                total_complaints: 0,
                submitted_count: 0,
                under_review_count: 0,
                investigation_count: 0,
                resolved_count: 0,
              },
              recent_complaints: [],
            },
          }),
      })
    );

    renderPassengerRoute('/dashboard');
    expect(await screen.findByText(/No Complaints Found Yet/i)).toBeInTheDocument();
  });

  it('renders complaint details with evidence, status timeline, and officer remarks', async () => {
    global.fetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        json: () =>
          Promise.resolve({
            success: true,
            data: {
              complaint: {
                tracking_code: 'WBR-2026-0001',
                route_number: '21G',
                district: 'Chennai',
                boarding_stop: 'Guindy Race Course',
                incident_time: '2026-12-01T08:45:00',
                category: 'free_bus_refusal',
                priority: 'high',
                status: 'investigation',
                language_code: 'en',
                description: 'Conductor refused zero-ticket.',
                updated_at: '2026-12-02T09:30:00',
              },
              evidence: [
                {
                  id: 1,
                  file_name: 'bus-21g-ticket-receipt.jpg',
                  file_type: 'image/jpeg',
                  notes: 'Photo of manual fare ticket.',
                  uploaded_at: '2026-12-01T08:48:00',
                },
              ],
              timeline: [
                {
                  id: 3,
                  new_status: 'investigation',
                  remarks: 'Trip log requested from Tambaram Depot supervisor.',
                  created_at: '2026-12-02T09:30:00',
                  actor_name: 'Meenakshi Raman',
                  actor_role: 'officer',
                  actor_depot: 'TBM-04',
                },
              ],
            },
          }),
      })
    );

    renderPassengerRoute('/dashboard/complaints/WBR-2026-0001');

    expect(await screen.findByText(/Complaint WBR-2026-0001/i)).toBeInTheDocument();
    expect(screen.getByText('bus-21g-ticket-receipt.jpg')).toBeInTheDocument();
    expect(screen.getByText(/Meenakshi Raman/i)).toBeInTheDocument();
    expect(screen.getByText(/Trip log requested from Tambaram Depot supervisor\./i)).toBeInTheDocument();
  });

  it('updates passenger profile and switches language cleanly', async () => {
    global.fetch = vi.fn((url, opts) => {
      if (opts?.method === 'PATCH') {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                profile: {
                  id: 3,
                  full_name: 'Ananya K',
                  phone: '9840077889',
                  email: 'ananya@example.com',
                  preferred_language: 'ta',
                },
              },
            }),
        });
      }
      return Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        json: () =>
          Promise.resolve({
            success: true,
            data: {
              profile: {
                id: 3,
                full_name: 'Ananya Krishnan',
                phone: '9840077889',
                email: 'citizen@womenbusrights.org',
                preferred_language: 'en',
              },
            },
          }),
      });
    });

    renderPassengerRoute('/dashboard/profile');

    expect(await screen.findByDisplayValue('Ananya Krishnan')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Ananya K' } });
    fireEvent.change(screen.getByLabelText(/Preferred Language/i), { target: { value: 'ta' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Profile Changes/i }));

    await waitFor(() => {
      expect(screen.getByText(/சுயவிவரம் புதுப்பிக்கப்பட்டது/i)).toBeInTheDocument();
    });
  });
});
