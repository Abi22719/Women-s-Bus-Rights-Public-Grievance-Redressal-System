import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { ToastProvider } from '../context/ToastContext';
import { NotificationBell } from '../components/notifications/NotificationBell';
import { NotificationsCentrePage } from '../pages/NotificationsCentrePage';
import { notificationsService } from '../services/notificationsService';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 1, full_name: 'Admin User', role: 'admin' },
    role: 'admin',
  }),
}));

vi.mock('../services/notificationsService', () => ({
  notificationsService: {
    listNotifications: vi.fn(),
    markRead: vi.fn(),
    markAllRead: vi.fn(),
    getPreferences: vi.fn(),
    updatePreferences: vi.fn(),
    getEscalationRules: vi.fn(),
    updateEscalationRules: vi.fn(),
    runEscalationSweep: vi.fn(),
  },
}));

const sampleNotifs = [
  {
    id: 10,
    tracking_code: 'WBR-2026-100501',
    event_type: 'admin_unassigned_complaint',
    title: 'Unassigned Complaint Alert (WBR-2026-100501)',
    preview_text: 'Complaint WBR-2026-100501 awaited assignment beyond 24h.',
    is_read: false,
    created_at: '2026-12-04T10:00:00Z',
    deliveries: [
      { id: 1, channel: 'in_app', status: 'delivered', provider_name: 'in_app_db' },
      { id: 2, channel: 'email', status: 'skipped_unconfigured', provider_name: 'disabled' },
    ],
  },
];

describe('Module 16 — Notification Bell, Notification Centre, Preferences & Escalation Rules UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    notificationsService.listNotifications.mockResolvedValue({
      data: {
        notifications: sampleNotifs,
        unread_count: 1,
        preferences: {
          in_app_enabled: true,
          email_enabled: true,
          sms_enabled: false,
          status_updates_enabled: true,
          escalation_alerts_enabled: true,
        },
      },
    });
    notificationsService.markRead.mockResolvedValue({ data: { is_read: true } });
    notificationsService.markAllRead.mockResolvedValue({ data: { all_read: true } });
    notificationsService.updatePreferences.mockResolvedValue({
      data: {
        preferences: {
          in_app_enabled: true,
          email_enabled: true,
          sms_enabled: true,
          status_updates_enabled: true,
          escalation_alerts_enabled: true,
        },
      },
    });
    notificationsService.getEscalationRules.mockResolvedValue({
      data: {
        rules: [
          {
            id: 1,
            rule_code: 'unassigned_24h',
            rule_name: 'Unassigned Complaint Alert (Admin)',
            trigger_condition: 'unassigned_hours',
            threshold_hours: 24,
            target_role: 'admin',
            is_active: true,
            service_policy_note: 'Configured service policy window.',
          },
        ],
      },
    });
    notificationsService.updateEscalationRules.mockResolvedValue({ data: { rules: [] } });
    notificationsService.runEscalationSweep.mockResolvedValue({
      data: { sweep: { evaluated_complaints: 3, unassigned_alerts: 1, overdue_admin_alerts: 0 } },
    });
  });

  it('renders notification bell unread count, mark read, preferences save, and admin escalation rules', async () => {
    render(
      <MemoryRouter>
        <AccessibilityProvider>
          <ToastProvider>
            <NotificationBell />
            <NotificationsCentrePage />
          </ToastProvider>
        </AccessibilityProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('Notification Centre (1)')).toBeInTheDocument();
    expect(screen.getByText('IN_APP: delivered')).toBeInTheDocument();

    // Bell opens popover and marks read
    fireEvent.click(screen.getByRole('button', { name: 'Open notifications' }));
    expect(await screen.findAllByText('Unassigned Complaint Alert (WBR-2026-100501)')).toHaveLength(2);

    fireEvent.click(screen.getAllByRole('button', { name: 'Mark as Read' })[0]);
    await waitFor(() => {
      expect(notificationsService.markRead).toHaveBeenCalledWith(10);
    });

    // Preferences tab
    fireEvent.click(screen.getByRole('button', { name: 'Notification Preferences' }));
    fireEvent.click(screen.getByLabelText(/SMS notifications/i));
    fireEvent.click(screen.getByRole('button', { name: 'Save Preferences' }));
    await waitFor(() => {
      expect(notificationsService.updatePreferences).toHaveBeenCalledWith(
        expect.objectContaining({ sms_enabled: true })
      );
    });

    // Admin Escalation Rules tab
    fireEvent.click(screen.getByRole('button', { name: 'Escalation Rules' }));
    expect(await screen.findByText('Unassigned Complaint Alert (Admin)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Run Escalation Check' }));
    await waitFor(() => {
      expect(notificationsService.runEscalationSweep).toHaveBeenCalled();
    });
  });
});
