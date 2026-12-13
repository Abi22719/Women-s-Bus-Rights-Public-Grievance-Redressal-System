import { apiClient } from './apiClient';

function toQuery(params = {}) {
  const clean = Object.fromEntries(
    Object.entries(params).filter(([, val]) => val !== '' && val !== undefined && val !== null && val !== false)
  );
  const qs = new URLSearchParams(clean).toString();
  return qs ? `?${qs}` : '';
}

export const dashboardService = {
  getOfficerQueue: (params = {}) => apiClient.get(`/officer/queue${toQuery(params)}`),
  getOfficerComplaintDetails: (trackingCode) =>
    apiClient.get(`/officer/complaints/${encodeURIComponent(trackingCode)}`),
  acceptOfficerComplaint: (trackingCode, remarks = '') =>
    apiClient.post(`/officer/complaints/${encodeURIComponent(trackingCode)}/accept`, { remarks }),
  addOfficerNote: (trackingCode, payload) =>
    apiClient.post(`/officer/complaints/${encodeURIComponent(trackingCode)}/notes`, payload),
  recordOfficerFindings: (trackingCode, payload) =>
    apiClient.post(`/officer/complaints/${encodeURIComponent(trackingCode)}/findings`, payload),
  requestOfficerInfo: (trackingCode, message) =>
    apiClient.post(`/officer/complaints/${encodeURIComponent(trackingCode)}/request-info`, { message }),
  updateOfficerComplaintStatus: (trackingCode, payload) =>
    apiClient.patch(`/officer/complaints/${encodeURIComponent(trackingCode)}/status`, payload),
  listOfficerEvidence: (params = {}) => apiClient.get(`/officer/evidence${toQuery(params)}`),
  getOfficerProfile: () => apiClient.get('/officer/profile'),
  updateOfficerProfile: (payload) => apiClient.patch('/officer/profile', payload),
  assignOfficerDepartment: (trackingCode, payload) =>
    apiClient.patch(`/officer/complaints/${encodeURIComponent(trackingCode)}/department`, payload),
  escalateOfficerComplaint: (trackingCode, reason) =>
    apiClient.post(`/officer/complaints/${encodeURIComponent(trackingCode)}/escalate`, { reason }),
  getOfficerReport: (format = 'json') => apiClient.get(`/officer/report?format=${encodeURIComponent(format)}`),
  getAdminOverview: () => apiClient.get('/admin/overview'),
  listAdminComplaints: (params = {}) => apiClient.get(`/admin/complaints${toQuery(params)}`),
  getAdminComplaintDetail: (trackingCode) =>
    apiClient.get(`/admin/complaints/${encodeURIComponent(trackingCode)}`),
  assignComplaintOfficer: (trackingCode, payload) =>
    apiClient.post(`/admin/complaints/${encodeURIComponent(trackingCode)}/assign`, payload),
  assignAdminDepartment: (trackingCode, payload) =>
    apiClient.patch(`/admin/complaints/${encodeURIComponent(trackingCode)}/department`, payload),
  escalateAdminOverdue: (payload = {}) => apiClient.post('/admin/escalate-overdue', payload),
  getAdminSummaryReport: (format = 'json') => apiClient.get(`/admin/reports/summary?format=${encodeURIComponent(format)}`),
  updateAdminComplaintStatus: (trackingCode, payload) =>
    apiClient.patch(`/admin/complaints/${encodeURIComponent(trackingCode)}/status`, payload),
  addAdminInternalNote: (trackingCode, note) =>
    apiClient.post(`/admin/complaints/${encodeURIComponent(trackingCode)}/notes`, { note }),
  listOfficers: () => apiClient.get('/admin/officers'),
  listAdminEvidence: () => apiClient.get('/admin/evidence'),
  listAdminDistricts: () => apiClient.get('/admin/districts'),
  listAuditLogs: (params = {}) => apiClient.get(`/admin/audit-logs${toQuery(params)}`),
  getAdminSettings: () => apiClient.get('/admin/settings'),
  updateAdminSettings: (payload) => apiClient.put('/admin/settings', payload),
  listUsers: () => apiClient.get('/admin/users'),
  createUser: (payload) => apiClient.post('/admin/users', payload),
  updateUserRole: (userId, payload) => apiClient.patch(`/admin/users/${userId}/role`, payload),
  getAdminRecurrence: (params = {}) => apiClient.get(`/admin/recurrence${toQuery(params)}`),
  reviewRecurrenceCluster: (payload) => apiClient.post('/admin/recurrence/review', payload),
};
