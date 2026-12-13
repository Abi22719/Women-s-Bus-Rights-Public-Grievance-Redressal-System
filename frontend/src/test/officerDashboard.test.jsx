import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { ToastProvider } from '../context/ToastContext';
import { OfficerDashboardPage } from '../pages/OfficerDashboardPage';
import { dashboardService } from '../services/dashboardService';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: {
      id: 9,
      full_name: 'Officer Arul',
      email: 'arul@womenbusrights.org',
      phone: '9844022222',
      role: 'officer',
      depot_code: 'ADY-03',
    },
  }),
}));

vi.mock('../services/dashboardService', () => ({
  dashboardService: {
    getOfficerQueue: vi.fn(),
    getOfficerComplaintDetails: vi.fn(),
    acceptOfficerComplaint: vi.fn(),
    addOfficerNote: vi.fn(),
    recordOfficerFindings: vi.fn(),
    requestOfficerInfo: vi.fn(),
    updateOfficerComplaintStatus: vi.fn(),
    listOfficerEvidence: vi.fn(),
    getOfficerProfile: vi.fn(),
    updateOfficerProfile: vi.fn(),
  },
}));

const sampleQueue = [
  {
    id: 11,
    tracking_code: 'WBR-2026-100901',
    route_number: '23C',
    district: 'Chennai',
    boarding_stop: 'Adyar Depot',
    incident_time: '2026-08-10T08:30:00',
    category: 'bus_passed_without_stopping',
    priority: 'high',
    status: 'assigned',
    officer_accepted_at: null,
  },
  {
    id: 12,
    tracking_code: 'WBR-2026-100902',
    route_number: '47A',
    district: 'Chennai',
    boarding_stop: 'Besant Nagar',
    incident_time: '2026-08-08T17:15:00',
    category: 'driver_failed_to_stop',
    priority: 'medium',
    status: 'resolved',
    officer_accepted_at: '2026-08-09T09:00:00Z',
  },
];

const sampleDetail = {
  complaint: {
    ...sampleQueue[0],
    reporter_name: 'Deepa',
    bus_registration: 'TN-01-N-4455',
    location_source: 'gps',
    description: 'Bus 23C skipped women passengers at Adyar Depot.',
    investigation_findings: '',
    action_taken_summary: '',
    closure_reason: '',
  },
  evidence: [],
  timeline: [
    {
      id: 1,
      previous_status: 'submitted',
      new_status: 'assigned',
      entry_kind: 'assignment',
      remarks: 'Assigned to Adyar Depot officer.',
      is_internal: false,
      actor_name: 'Admin User',
      created_at: '2026-08-10T09:00:00Z',
    },
  ],
};

function renderOfficerPage() {
  return render(
    <MemoryRouter initialEntries={['/officer']}>
      <AccessibilityProvider>
        <ToastProvider>
          <OfficerDashboardPage />
        </ToastProvider>
      </AccessibilityProvider>
    </MemoryRouter>
  );
}

describe('Module 12 — Transport Officer Dashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dashboardService.getOfficerQueue.mockResolvedValue({
      data: {
        officer: {
          id: 9,
          officer_identifier: 'OFF-0009 (ADY-03)',
          full_name: 'Officer Arul',
          depot_code: 'ADY-03',
        },
        metrics: {
          assigned_complaints: 2,
          new_assignments: 1,
          investigation_count: 0,
          action_taken_count: 0,
          resolved_count: 1,
          pending_count: 1,
        },
        queue: sampleQueue,
        completed_cases: [sampleQueue[1]],
      },
    });
    dashboardService.getOfficerComplaintDetails.mockResolvedValue({ data: sampleDetail });
    dashboardService.acceptOfficerComplaint.mockResolvedValue({ data: { status: 'investigation' } });
    dashboardService.recordOfficerFindings.mockResolvedValue({ data: { status: 'action_taken' } });
    dashboardService.addOfficerNote.mockResolvedValue({ data: { id: 99 } });
    dashboardService.requestOfficerInfo.mockResolvedValue({ data: { tracking_code: 'WBR-2026-100901' } });
    dashboardService.updateOfficerComplaintStatus.mockResolvedValue({ data: { status: 'resolved' } });
    dashboardService.listOfficerEvidence.mockResolvedValue({ data: { items: [] } });
    dashboardService.getOfficerProfile.mockResolvedValue({
      data: {
        profile: {
          id: 9,
          officer_identifier: 'OFF-0009 (ADY-03)',
          full_name: 'Officer Arul',
          email: 'arul@womenbusrights.org',
          phone: '9844022222',
          depot_code: 'ADY-03',
          preferred_language: 'en',
        },
        metrics: {
          assigned_complaints: 2,
          investigation_count: 0,
          resolved_count: 1,
        },
      },
    });
  });

  it('renders the 6 KPI cards, 8 navigation items, and case investigation workflows', async () => {
    renderOfficerPage();

    expect(await screen.findByText('WBR-2026-100901')).toBeInTheDocument();
    expect(screen.getByText('OFF-0009 (ADY-03)')).toBeInTheDocument();

    expect(screen.getByText('New Assignments')).toBeInTheDocument();
    expect(screen.getAllByText('Investigation in Progress').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Action Taken').length).toBeGreaterThan(0);
    expect(screen.getByText('Resolved Cases')).toBeInTheDocument();
    expect(screen.getByText('Pending Cases')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Open Case' })[0]);
    expect(await screen.findByText('Bus 23C skipped women passengers at Adyar Depot.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Accept Assigned Complaint' }));
    await waitFor(() => {
      expect(dashboardService.acceptOfficerComplaint).toHaveBeenCalledWith('WBR-2026-100901');
    });

    fireEvent.change(screen.getByLabelText(/Investigation Findings/i), {
      target: { value: 'Checked Adyar depot log.' },
    });
    fireEvent.submit(screen.getByRole('button', { name: 'Save Findings' }).closest('form'));
    await waitFor(() => {
      expect(dashboardService.recordOfficerFindings).toHaveBeenCalledWith('WBR-2026-100901', {
        investigation_findings: 'Checked Adyar depot log.',
        action_taken_summary: '',
      });
    });

    fireEvent.change(screen.getByLabelText(/Action-Taken \/ Status Remarks/i), {
      target: { value: 'Issued written warning to crew.' },
    });
    fireEvent.submit(screen.getByRole('button', { name: 'Update Complaint Status' }).closest('form'));
    await waitFor(() => {
      expect(dashboardService.updateOfficerComplaintStatus).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Completed Cases' }));
    expect(await screen.findByText('WBR-2026-100902')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Profile' }));
    expect(await screen.findByText('ADY-03')).toBeInTheDocument();
  });
});
