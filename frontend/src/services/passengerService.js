import { apiClient } from './apiClient';

export const passengerService = {
  getOverview: () => apiClient.get('/passenger/overview'),
  listMyComplaints: (params = {}) => {
    const clean = Object.fromEntries(
      Object.entries(params).filter(([, val]) => val !== '' && val !== undefined && val !== null)
    );
    const qs = new URLSearchParams(clean).toString();
    return apiClient.get(`/passenger/complaints${qs ? `?${qs}` : ''}`);
  },
  getComplaintDetails: (trackingCode) =>
    apiClient.get(`/passenger/complaints/${encodeURIComponent(trackingCode)}`),
  getNotifications: () => apiClient.get('/passenger/notifications'),
  getProfile: () => apiClient.get('/passenger/profile'),
  updateProfile: (payload) => apiClient.patch('/passenger/profile', payload),
  exportMyData: () => apiClient.get('/passenger/privacy/export'),
  getDeletionRequests: () => apiClient.get('/passenger/privacy/deletion-request'),
  requestAccountDeletion: (payload) => apiClient.post('/passenger/privacy/deletion-request', payload),
};
