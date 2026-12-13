import { apiClient } from './apiClient';

export const notificationsService = {
  listNotifications: (unreadOnly = false) =>
    apiClient.get(`/notifications${unreadOnly ? '?unread_only=1' : ''}`),
  markRead: (id) => apiClient.patch(`/notifications/${id}/read`, {}),
  markAllRead: () => apiClient.post('/notifications/read-all', {}),
  getPreferences: () => apiClient.get('/notifications/preferences'),
  updatePreferences: (payload) => apiClient.put('/notifications/preferences', payload),
  getEscalationRules: () => apiClient.get('/notifications/escalation-rules'),
  updateEscalationRules: (rules) => apiClient.put('/notifications/escalation-rules', { rules }),
  runEscalationSweep: () => apiClient.post('/notifications/escalations/run', {}),
};
