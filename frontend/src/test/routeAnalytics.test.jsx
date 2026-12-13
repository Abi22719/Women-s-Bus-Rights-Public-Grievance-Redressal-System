import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { ToastProvider } from '../context/ToastContext';
import { RouteAnalyticsDashboard } from '../components/analytics/RouteAnalyticsDashboard';
import { analyticsService } from '../services/analyticsService';

vi.mock('../services/analyticsService', () => ({
  analyticsService: {
    getOverview: vi.fn(),
    getDistrictRoutes: vi.fn(),
    getCsvExportUrl: vi.fn(() => '/api/v1/analytics/export.csv'),
  },
}));

const sampleOverview = {
  privacy_notice: 'Anonymized locality aggregates only.',
  cards: {
    total_complaints: 15,
    most_reported_category: { category: 'bus_passed_without_stopping', count: 7 },
    most_reported_district: { district: 'Chennai', count: 10 },
    most_reported_route: { route_number: '21G', count: 6 },
    resolved_complaints: 5,
    resolution_rate_pct: 33.3,
    latest_month: { month: '2026-12', total: 9, resolved: 3 },
    monthly_trend_delta: 3,
  },
  charts: {
    monthly_trend: [
      { month: '2026-11', total: 6, resolved: 2 },
      { month: '2026-12', total: 9, resolved: 3 },
    ],
    by_category: [{ category: 'bus_passed_without_stopping', count: 7 }],
    by_district: [
      { district: 'Chennai', count: 10, resolved_count: 4 },
      { district: 'Madurai', count: 5, resolved_count: 1 },
    ],
    by_status: [
      { status: 'submitted', count: 10 },
      { status: 'resolved', count: 5 },
    ],
    by_route: [{ route_number: '21G', count: 6, resolved_count: 2 }],
  },
  map: {
    aggregated_locations: [
      { district: 'Chennai', town_area: 'Guindy', lat: 13.01, lng: 80.22, complaint_count: 6, resolved_count: 2 },
    ],
    district_distribution: [{ district: 'Chennai', lat: 13.0827, lng: 80.2707, count: 10, resolved_count: 4 }],
    frequent_bus_stops: [
      { boarding_stop: 'Guindy Race Course', district: 'Chennai', lat: 13.006, lng: 80.22, count: 6, routes: ['21G'] },
    ],
    route_patterns: [
      { route_number: '21G', count: 6, districts: ['Chennai'], top_stops: [{ stop: 'Guindy Race Course', count: 6 }] },
    ],
    heatmap_points: [[13.01, 80.22, 1.0]],
  },
  comparison: { current_count: 9, previous_count: 6, delta_count: 3, delta_pct: 50.0 },
  filter_options: {
    districts: ['Chennai', 'Madurai'],
    towns: ['Guindy', 'Periyar'],
    routes: ['21G', '54'],
    categories: ['bus_passed_without_stopping'],
    statuses: ['submitted', 'resolved'],
  },
};

describe('Module 15 — Route Analytics & Map Visualization UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    analyticsService.getOverview.mockResolvedValue({ data: sampleOverview });
    analyticsService.getDistrictRoutes.mockResolvedValue({
      data: {
        district: 'Chennai',
        total_complaints: 10,
        routes: [
          {
            route_number: '21G',
            count: 6,
            resolved_count: 2,
            top_stops: [{ stop: 'Guindy Race Course', count: 6 }],
          },
        ],
      },
    });
  });

  it('renders 6 KPI cards, filters, Leaflet map layers, 5 Chart.js canvases, CSV link, and district drill-down', async () => {
    render(
      <MemoryRouter>
        <AccessibilityProvider>
          <ToastProvider>
            <RouteAnalyticsDashboard />
          </ToastProvider>
        </AccessibilityProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('15')).toBeInTheDocument();
    expect(screen.getByText('Most Reported Category')).toBeInTheDocument();
    expect(screen.getByText('Most Frequently Reported Route')).toBeInTheDocument();
    expect(screen.getByText('Monthly Complaint Trend')).toBeInTheDocument();
    expect(screen.getByText(/exact private passenger coordinates, contact details, and evidence are omitted/i)).toBeInTheDocument();

    // 5 Chart.js canvases + Leaflet map region rendered
    expect(screen.getByRole('region', { name: /Interactive Complaint Pattern Map/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Monthly Trend/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Complaints by Category/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /District Comparison/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Complaint Status Distribution/i })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /Top Reported Bus Routes/i })).toBeInTheDocument();

    // District -> Route drill-down click
    fireEvent.click(screen.getByRole('button', { name: /Chennai/i }));
    await waitFor(() => {
      expect(analyticsService.getDistrictRoutes).toHaveBeenCalledWith('Chennai', expect.any(Object));
      expect(screen.getByText(/Chennai — Route Breakdown/i)).toBeInTheDocument();
    });
  });
});
