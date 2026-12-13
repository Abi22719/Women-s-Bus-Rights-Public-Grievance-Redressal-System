import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { AppRoutes } from '../App';

function renderAdminPortal() {
  localStorage.setItem(
    'wbr_auth_session',
    JSON.stringify({
      token: 'admin-jwt-token',
      user: {
        id: 1,
        full_name: 'Kavitha Admin',
        role: 'admin',
        preferred_language: 'en',
      },
    })
  );

  return render(
    <AccessibilityProvider>
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={['/admin']}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </AccessibilityProvider>
  );
}

describe('Module 11: Administrative Portal', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders dark-green sidebar sections, 6 KPI overview cards, complaint management with confirmation dialog, analytics, officers, audit logs, and settings', async () => {
    global.fetch = vi.fn((url, opts) => {
      const sUrl = String(url);
      if (sUrl.includes('/admin/overview')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                metrics: {
                  total_complaints: 12,
                  new_complaints: 4,
                  under_review_count: 2,
                  assigned_count: 3,
                  resolved_count: 3,
                  overdue_count: 1,
                },
                by_category: [{ category: 'bus_passed_without_stopping', count: 7 }],
                by_month: [{ month: '2026-12', total: 12, resolved: 3 }],
                by_district: [{ district: 'Chennai', count: 8, resolved_count: 2 }],
                by_route: [{ route_number: '21G', count: 5, resolved_count: 2 }],
                resolution_stats: {
                  resolution_rate_pct: 25.0,
                  avg_resolution_hours: 14.5,
                  resolved_count: 3,
                  rejected_count: 0,
                },
              },
            }),
        });
      }
      if (sUrl.includes('/admin/complaints/WBR-2026-100245/assign') && opts?.method === 'POST') {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: { tracking_code: 'WBR-2026-100245', status: 'assigned' },
            }),
        });
      }
      if (sUrl.includes('/admin/complaints/WBR-2026-100245')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                complaint: {
                  tracking_code: 'WBR-2026-100245',
                  category: 'bus_passed_without_stopping',
                  route_number: '21G',
                  district: 'Chennai',
                  boarding_stop: 'Guindy',
                  priority: 'high',
                  status: 'submitted',
                  description: 'Bus skipped waiting women passengers at Guindy stop.',
                },
                evidence: [],
                timeline: [
                  {
                    id: 1,
                    new_status: 'submitted',
                    remarks: 'Initial submission logged.',
                    is_internal: false,
                    created_at: '2026-12-03T08:00:00Z',
                  },
                ],
              },
            }),
        });
      }
      if (sUrl.includes('/admin/complaints')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                complaints: [
                  {
                    id: 1,
                    tracking_code: 'WBR-2026-100245',
                    category: 'bus_passed_without_stopping',
                    route_number: '21G',
                    district: 'Chennai',
                    status: 'submitted',
                    priority: 'high',
                    is_overdue: true,
                  },
                ],
                pagination: { page: 1, page_size: 10, total: 1, total_pages: 1 },
              },
            }),
        });
      }
      if (sUrl.includes('/admin/officers')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                officers: [
                  {
                    id: 2,
                    officer_identifier: 'OFF-0002 (TBM-04)',
                    full_name: 'Meenakshi Raman',
                    depot_code: 'TBM-04',
                    is_active: true,
                    assigned_count: 1,
                  },
                ],
                assignments: [
                  {
                    officer_id: 2,
                    officer_identifier: 'OFF-0002 (TBM-04)',
                    tracking_code: 'WBR-2026-100111',
                    assigned_at: '2026-12-03T10:00:00Z',
                    status: 'assigned',
                  },
                ],
              },
            }),
        });
      }
      if (sUrl.includes('/admin/audit-logs')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                audit_logs: [
                  {
                    id: 1,
                    action_type: 'ASSIGN_OFFICER',
                    target_id: 'WBR-2026-100111',
                    summary: 'Assigned WBR-2026-100111 to OFF-0002 (TBM-04)',
                    actor_name: 'Kavitha Admin',
                    created_at: '2026-12-03T10:00:00Z',
                  },
                ],
              },
            }),
        });
      }
      if (sUrl.includes('/admin/districts')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                districts: [{ district: 'Chennai', total_complaints: 8, resolved_count: 2, mapped_stops: 4 }],
              },
            }),
        });
      }
      if (sUrl.includes('/admin/evidence')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () => Promise.resolve({ success: true, data: { evidence: [] } }),
        });
      }
      if (sUrl.includes('/admin/settings')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                settings: {
                  sla_overdue_days: '7',
                  max_evidence_files: '5',
                  require_rejection_reason: '1',
                  allow_anonymous_complaints: '1',
                },
              },
            }),
        });
      }
      if (sUrl.includes('/admin/users')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () => Promise.resolve({ success: true, data: { users: [] } }),
        });
      }
      return Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        json: () => Promise.resolve({ success: true, data: {} }),
      });
    });

    renderAdminPortal();

    // 6 KPI Cards on Overview
    expect(await screen.findByText('Total Complaints')).toBeInTheDocument();
    expect(screen.getAllByText('New Complaints').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Under Review').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Assigned').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Resolved').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Overdue').length).toBeGreaterThanOrEqual(1);

    // All 12 Sidebar sections rendered
    const navButtons = [
      'Overview',
      'All Complaints',
      'New Complaints',
      'Complaint Categories',
      'District Management',
      'Officer Management',
      'Evidence Review',
      'Analytics',
      'Reports',
      'User Management',
      'Audit Logs',
      'Settings',
    ];
    navButtons.forEach((label) => {
      expect(screen.getAllByRole('button', { name: new RegExp(`^${label}$`, 'i') }).length).toBeGreaterThanOrEqual(1);
    });

    // Manage complaint -> Assign Officer with Confirmation Dialog
    fireEvent.click(await screen.findByRole('button', { name: /^Manage$/i }));
    expect(await screen.findByText(/Complaint Administration — WBR-2026-100245/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Authorized Officer/i), { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: /^Assign Officer$/i }));
    expect(await screen.findByText(/Confirm Administrative Action/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Confirm & Proceed/i }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/admin/complaints/WBR-2026-100245/assign'),
        expect.objectContaining({ method: 'POST' })
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Close dialog/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Switch to Analytics section
    fireEvent.click(screen.getByRole('button', { name: /^Analytics$/i }));
    expect(await screen.findByText(/Complaint Totals by Month/i)).toBeInTheDocument();
    expect(screen.getByText(/Route Patterns/i)).toBeInTheDocument();
    expect(screen.getByText(/25%/i)).toBeInTheDocument();

    // Switch to Officer Management section
    fireEvent.click(screen.getByRole('button', { name: /^Officer Management$/i }));
    expect((await screen.findAllByText('OFF-0002 (TBM-04)')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('WBR-2026-100111')).toBeInTheDocument();

    // Switch to Audit Logs section
    fireEvent.click(screen.getByRole('button', { name: /^Audit Logs$/i }));
    expect(await screen.findByText(/Assigned WBR-2026-100111 to OFF-0002/i)).toBeInTheDocument();
  }, 15000);
});
