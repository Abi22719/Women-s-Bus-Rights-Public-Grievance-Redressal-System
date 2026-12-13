import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../App';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { LAST_SUBMITTED_COMPLAINT_KEY } from '../pages/ComplaintSuccessPage';

function renderAt(initialEntry) {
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

describe('Government Grievance System Upgrade — Frontend Modules', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('rejects citizen accounts on /officer/login and routes authorized officers to /officer', async () => {
    let loginAttempt = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((url, opts = {}) => {
        const target = String(url);
        if (target.includes('/auth/login')) {
          loginAttempt += 1;
          const user =
            loginAttempt === 1
              ? { id: 10, full_name: 'Citizen User', role: 'citizen' }
              : { id: 2, full_name: 'Lakshmi Officer', role: 'officer' };
          return Promise.resolve({
            ok: true,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () => Promise.resolve({ success: true, data: { token: 'tok-xyz', user } }),
          });
        }
        if (target.includes('/officer/queue')) {
          return Promise.resolve({
            ok: true,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () =>
              Promise.resolve({
                success: true,
                data: {
                  queue: [],
                  completed_cases: [],
                  metrics: { assigned_complaints: 0, new_assignments: 0, investigation_count: 0, action_taken_count: 0, resolved_count: 0, pending_count: 0 },
                  officer: { id: 2, officer_identifier: 'OFF-0002', full_name: 'Lakshmi Officer', role: 'officer' },
                },
              }),
          });
        }
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () => Promise.resolve({ success: true, data: { notifications: [], unread_count: 0, connected: true } }),
        });
      })
    );

    renderAt('/officer/login');
    fireEvent.change(screen.getByLabelText(/Mobile Number or Email/i), { target: { value: 'citizen@example.com' } });
    fireEvent.change(screen.getByPlaceholderText(/Enter your password/i), { target: { value: 'Pass@1234!' } });
    fireEvent.click(screen.getByRole('button', { name: /Government Transport Officer Login/i }));

    await waitFor(() => {
      expect(screen.getByText(/does not hold Officer or Administrator privileges/i)).toBeInTheDocument();
    });

    // Authorized officer succeeds and navigates to /officer
    fireEvent.change(screen.getByLabelText(/Mobile Number or Email/i), { target: { value: 'officer@womenbusrights.org' } });
    fireEvent.click(screen.getByRole('button', { name: /Government Transport Officer Login/i }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Assigned Complaint Queue/i })).toBeInTheDocument();
    });
  });

  it('displays department routing, download report, honest disclosure, and records external submission on Success Page', async () => {
    sessionStorage.setItem(
      LAST_SUBMITTED_COMPLAINT_KEY,
      JSON.stringify({
        tracking_code: 'WBR-2026-88001',
        reporter_name: 'Kavya',
        category: 'driver_failed_to_stop',
        route_number: '21G',
        district: 'Chennai',
        boarding_stop: 'Guindy',
        status: 'submitted',
        receipt_token: 'hmac-test-token',
        department_routing: {
          department_code: 'MTC_CHENNAI',
          department_name: 'Metropolitan Transport Corporation (MTC Chennai) — Grievance Cell',
          authority_office: 'MTC Pallavan House Head Office & District Depot Vigilance',
          external_integration_available: false,
          external_submission_confirmed: false,
          official_channels: [
            { id: 'tn_cm_helpline', name: 'Tamil Nadu CM Helpline', portal_url: 'https://cmhelpline.tnega.org/', helpline: '1100' },
          ],
          official_helplines: [{ name: 'Women Helpline', number: '181' }],
        },
      })
    );

    vi.stubGlobal(
      'fetch',
      vi.fn((url) => {
        if (String(url).includes('/external-confirmation')) {
          return Promise.resolve({
            ok: true,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () =>
              Promise.resolve({
                success: true,
                data: {
                  department_routing: {
                    department_code: 'MTC_CHENNAI',
                    department_name: 'Metropolitan Transport Corporation (MTC Chennai) — Grievance Cell',
                    authority_office: 'MTC Pallavan House Head Office',
                    external_integration_available: false,
                    external_submission_confirmed: true,
                    external_channel: 'tn_cm_helpline',
                    external_reference_number: 'CMH-2026-7711',
                    official_channels: [],
                  },
                },
              }),
          });
        }
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () => Promise.resolve({ success: true, data: {} }),
        });
      })
    );

    renderAt('/complaints/success');
    expect(screen.getByText(/Government Department Routing/i)).toBeInTheDocument();
    expect(screen.getByText(/Important Government Portal Disclosure/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download Complaint Report/i })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/External Grievance Reference Number/i), {
      target: { value: 'CMH-2026-7711' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Confirm External Submission/i }));

    await waitFor(() => {
      expect(screen.getAllByText(/External Submission Confirmed/i).length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getByText(/CMH-2026-7711/i)).toBeInTheDocument();
  });

  it('displays department assigned, officer status, investigation progress, action taken, and resolution remarks on Track Page', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url) => {
        if (String(url).includes('/complaints/WBR-2026-88002')) {
          return Promise.resolve({
            ok: true,
            headers: new Headers({ 'content-type': 'application/json' }),
            json: () =>
              Promise.resolve({
                success: true,
                data: {
                  complaint: {
                    tracking_code: 'WBR-2026-88002',
                    category: 'driver_failed_to_stop',
                    route_number: '47A',
                    district: 'Madurai',
                    status: 'resolved',
                    department_assigned: 'TNSTC Madurai Division — Regional Grievance Office',
                    officer_assignment_status: 'Assigned to Depot Officer',
                    investigation_progress: 'Investigation updates logged',
                    action_taken: 'Driver counselled and fined per depot memo.',
                    resolution_remarks: 'Verified and closed after passenger acknowledgement.',
                    department_routing: {
                      department_code: 'TNSTC_MADURAI',
                      department_name: 'TNSTC Madurai Division — Regional Grievance Office',
                      authority_office: 'TNSTC Madurai Divisional Depot Control',
                      external_integration_available: false,
                      external_submission_confirmed: false,
                      official_channels: [],
                    },
                  },
                  timeline: [],
                },
              }),
          });
        }
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () => Promise.resolve({ success: true, data: {} }),
        });
      })
    );

    renderAt('/track?code=WBR-2026-88002');
    await waitFor(() => {
      expect(screen.getAllByText(/TNSTC Madurai Division/i).length).toBeGreaterThanOrEqual(1);
    });
    expect(screen.getByText(/Assigned to Depot Officer/i)).toBeInTheDocument();
    expect(screen.getByText(/Investigation updates logged/i)).toBeInTheDocument();
    expect(screen.getByText(/Driver counselled and fined per depot memo\./i)).toBeInTheDocument();
    expect(screen.getByText(/Verified and closed after passenger acknowledgement\./i)).toBeInTheDocument();
  });
});
