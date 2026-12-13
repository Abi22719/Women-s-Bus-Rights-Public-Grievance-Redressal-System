import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { AppRoutes } from '../App';

function renderTrackRoute(initialEntry = '/track') {
  return render(
    <AccessibilityProvider>
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </AccessibilityProvider>
  );
}

describe('Module 10: Complaint Tracking System', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('displays limited public tracking details, 7-stage vertical timeline, and update history', async () => {
    global.fetch = vi.fn((url) => {
      if (String(url).includes('/complaints/WBR-2026-100245')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                access_scope: 'public_limited',
                complaint: {
                  tracking_code: 'WBR-2026-100245',
                  category: 'bus_passed_without_stopping',
                  route_number: '21G',
                  district: 'Chennai',
                  incident_time: '2026-12-03T08:15:00',
                  created_at: '2026-12-03T08:30:00Z',
                  updated_at: '2026-12-03T11:45:00Z',
                  status: 'investigation',
                  priority: 'high',
                  public_remarks: 'Depot supervisor examining bus GPS log.',
                  access_scope: 'public_limited',
                },
                timeline: [
                  {
                    id: 1,
                    previous_status: null,
                    new_status: 'submitted',
                    remarks: 'Complaint submitted with tracking code WBR-2026-100245.',
                    created_at: '2026-12-03T08:30:00Z',
                  },
                  {
                    id: 2,
                    previous_status: 'submitted',
                    new_status: 'received',
                    remarks: 'Control room acknowledged receipt.',
                    created_at: '2026-12-03T09:00:00Z',
                  },
                  {
                    id: 3,
                    previous_status: 'received',
                    new_status: 'investigation',
                    remarks: 'Depot supervisor examining bus GPS log.',
                    created_at: '2026-12-03T11:45:00Z',
                  },
                ],
              },
            }),
        });
      }
      return Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        json: () => Promise.resolve({ success: true, data: {} }),
      });
    });

    renderTrackRoute('/track?code=WBR-2026-100245');

    expect(await screen.findByText(/Complaint WBR-2026-100245/i)).toBeInTheDocument();
    expect(screen.getByText(/Public Limited View/i)).toBeInTheDocument();
    expect(screen.getByText('21G')).toBeInTheDocument();
    expect(screen.getByText('Chennai')).toBeInTheDocument();

    // All 7 canonical pipeline steps rendered
    expect(screen.getByText(/1\. Submitted/i)).toBeInTheDocument();
    expect(screen.getByText(/2\. Received/i)).toBeInTheDocument();
    expect(screen.getByText(/3\. Under Review/i)).toBeInTheDocument();
    expect(screen.getByText(/4\. Assigned to Officer/i)).toBeInTheDocument();
    expect(screen.getByText(/5\. Investigation in Progress/i)).toBeInTheDocument();
    expect(screen.getByText(/6\. Action Taken/i)).toBeInTheDocument();
    expect(screen.getByText(/7\. Resolved or Closed/i)).toBeInTheDocument();

    // Update history preserves all transitions
    expect(screen.getAllByText('Control room acknowledged receipt.').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Depot supervisor examining bus GPS log.').length).toBeGreaterThanOrEqual(2);
  });

  it('displays Rejected status explanation and allows authenticated users to track from complaint history', async () => {
    localStorage.setItem(
      'wbr_auth_session',
      JSON.stringify({
        token: 'passenger-jwt',
        user: { id: 3, full_name: 'Ananya', role: 'citizen', preferred_language: 'en' },
      })
    );

    global.fetch = vi.fn((url) => {
      if (String(url).endsWith('/passenger/complaints')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                complaints: [
                  {
                    tracking_code: 'WBR-2026-100300',
                    category: 'driver_failed_to_stop',
                    route_number: '27B',
                    district: 'Chennai',
                    status: 'rejected',
                    created_at: '2026-12-03T10:00:00',
                  },
                ],
              },
            }),
        });
      }
      if (String(url).includes('/complaints/WBR-2026-100300')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                access_scope: 'authorized_full',
                complaint: {
                  tracking_code: 'WBR-2026-100300',
                  category: 'driver_failed_to_stop',
                  route_number: '27B',
                  district: 'Chennai',
                  incident_time: '2026-12-03T09:15:00',
                  created_at: '2026-12-03T10:00:00Z',
                  updated_at: '2026-12-03T12:00:00Z',
                  status: 'rejected',
                  priority: 'low',
                  public_remarks: 'Duplicate report merged with primary incident WBR-2026-100245.',
                  rejection_reason: 'Duplicate report merged with primary incident WBR-2026-100245.',
                  description: 'Private description visible only to authorized owner.',
                  access_scope: 'authorized_full',
                },
                timeline: [
                  {
                    id: 1,
                    previous_status: 'submitted',
                    new_status: 'rejected',
                    remarks: 'Duplicate report merged with primary incident WBR-2026-100245.',
                    actor_name: 'Meenakshi Raman',
                    actor_role: 'officer',
                    created_at: '2026-12-03T12:00:00Z',
                  },
                ],
              },
            }),
        });
      }
      return Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        json: () => Promise.resolve({ success: true, data: {} }),
      });
    });

    renderTrackRoute('/track');

    // Click complaint directly from authenticated history list
    const historyBtn = await screen.findByRole('button', { name: /WBR-2026-100300/i });
    fireEvent.click(historyBtn);

    expect(await screen.findByText(/Complaint Rejected — Explanation/i)).toBeInTheDocument();
    expect(screen.getByText(/Authorized Full View/i)).toBeInTheDocument();
    expect(screen.getByText('Private description visible only to authorized owner.')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getAllByText(/Duplicate report merged/i).length).toBeGreaterThanOrEqual(2);
    });
  });
});
