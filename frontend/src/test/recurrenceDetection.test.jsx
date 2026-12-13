import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { ToastProvider } from '../context/ToastContext';
import { AdminRecurrencePanel } from '../components/admin/AdminRecurrencePanel';
import { dashboardService } from '../services/dashboardService';

vi.mock('../services/dashboardService', () => ({
  dashboardService: {
    getAdminRecurrence: vi.fn(),
    reviewRecurrenceCluster: vi.fn(),
  },
}));

const sampleAnalysis = {
  threshold: 0.55,
  window_days: 14,
  safeguard_notice:
    'Similarity groups and recurrence alerts are decision-support signals only. Do not automatically merge, reject, or accuse any individual based on similarity alone.',
  summary: {
    total_analyzed: 4,
    similar_groups_count: 1,
    pending_review_groups: 1,
    repeated_routes_count: 1,
    frequent_stops_count: 1,
    alerts_count: 1,
  },
  review_alerts: [
    {
      alert_id: 'alert-sim-1',
      alert_type: 'SIMILAR_CLUSTER',
      severity: 'high',
      title: '2 similar complaints on 21G',
      summary: 'Text + route/stop similarity score 84% within 1 day(s).',
      cluster_key: 'sim-abcd1234',
      tracking_codes: ['WBR-2026-100201', 'WBR-2026-100202'],
      human_decision: 'pending',
    },
  ],
  similar_groups: [
    {
      cluster_key: 'sim-abcd1234',
      cluster_type: 'similarity',
      complaint_codes: ['WBR-2026-100201', 'WBR-2026-100202'],
      complaint_count: 2,
      similarity_score: 0.84,
      match_signals: ['same_district', 'same_route', 'same_stop', 'text_similarity'],
      routes: ['21G'],
      districts: ['Chennai'],
      bus_stops: ['Guindy Race Course'],
      window_span_days: 1,
      human_decision: 'pending',
      review_notes: '',
      complaints: [
        {
          tracking_code: 'WBR-2026-100201',
          route_number: '21G',
          district: 'Chennai',
          boarding_stop: 'Guindy Race Course',
          status: 'submitted',
          incident_time: '2026-12-01T08:15:00Z',
          description_excerpt: 'Bus 21G skipped Guindy stop.',
        },
        {
          tracking_code: 'WBR-2026-100202',
          route_number: '21G',
          district: 'Chennai',
          boarding_stop: 'Guindy Race Course',
          status: 'under_review',
          incident_time: '2026-12-02T08:25:00Z',
          description_excerpt: 'MTC 21G passed Guindy without stopping.',
        },
      ],
    },
  ],
  repeated_routes: [
    { route_number: '21G', district: 'Chennai', total_reports: 2, window_reports: 2, stops_affected: 1 },
  ],
  frequent_bus_stops: [
    { boarding_stop: 'Guindy Race Course', district: 'Chennai', total_reports: 2, window_reports: 2, routes_affected: ['21G'] },
  ],
  by_district_recurrence: [
    { district: 'Chennai', total_complaints: 2, window_complaints: 2, repeated_route_count: 1, frequent_stop_count: 1 },
  ],
  monthly_trends: [
    { month: '2026-12', total_complaints: 2, recurring_complaints: 2, recurrence_rate_pct: 100 },
  ],
};

describe('Module 14 — Repeated Complaint Detection UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dashboardService.getAdminRecurrence.mockResolvedValue({ data: sampleAnalysis });
    dashboardService.reviewRecurrenceCluster.mockResolvedValue({ data: { decision: 'confirmed_related' } });
  });

  it('displays alerts, similarity groups, repeated routes/stops/trends, safeguard banner, and admin review actions', async () => {
    const onInspect = vi.fn();
    render(
      <MemoryRouter>
        <AccessibilityProvider>
          <ToastProvider>
            <AdminRecurrencePanel onInspectComplaint={onInspect} formatDateTime={(d) => d} />
          </ToastProvider>
        </AccessibilityProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('2 similar complaints on 21G')).toBeInTheDocument();
    expect(screen.getByText(/Never automatically merge, reject, or accuse/i)).toBeInTheDocument();
    expect(screen.getByText('WBR-2026-100201')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'View Details' })[0]);
    expect(onInspect).toHaveBeenCalledWith('WBR-2026-100201');

    fireEvent.change(screen.getByLabelText(/Admin Review Notes/i), {
      target: { value: 'Confirmed repeated morning trip issue.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Related' }));
    await waitFor(() => {
      expect(dashboardService.reviewRecurrenceCluster).toHaveBeenCalledWith({
        cluster_key: 'sim-abcd1234',
        cluster_type: 'similarity',
        complaint_codes: ['WBR-2026-100201', 'WBR-2026-100202'],
        decision: 'confirmed_related',
        review_notes: 'Confirmed repeated morning trip issue.',
      });
    });
  });
});
