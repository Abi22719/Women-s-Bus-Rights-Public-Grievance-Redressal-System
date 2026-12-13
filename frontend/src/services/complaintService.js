import { apiClient, uploadWithProgress } from './apiClient';

export const complaintService = {
  getHealth: () => apiClient.get('/health'),
  getDomainMetadata: () => apiClient.get('/meta/domain'),
  getPublicStats: () => apiClient.get('/complaints/stats'),
  listComplaints: (params = {}) => {
    const query = new URLSearchParams(params).toString();
    return apiClient.get(`/complaints${query ? `?${query}` : ''}`);
  },
  getByTrackingCode: (trackingCode) => apiClient.get(`/complaints/${encodeURIComponent(trackingCode)}`),
  getDraft: () => apiClient.get('/complaints/draft'),
  saveDraft: (currentStep, draft) => apiClient.put('/complaints/draft', { current_step: currentStep, draft }),
  clearDraft: () => apiClient.delete('/complaints/draft'),
  createComplaint: (payload, evidenceFiles = [], onUploadProgress = null) => {
    if (evidenceFiles && evidenceFiles.length > 0) {
      const formData = new FormData();
      formData.append('payload', JSON.stringify(payload));
      evidenceFiles.forEach((item) => {
        const fileObj = item instanceof File ? item : item?.file;
        if (fileObj) {
          formData.append('evidence', fileObj);
        }
      });
      return uploadWithProgress('/complaints', formData, onUploadProgress);
    }
    return apiClient.post('/complaints', payload);
  },
  listDepartments: () => apiClient.get('/routing/departments'),
  resolveDepartmentRouting: (payload) => apiClient.post('/routing/resolve', payload),
  confirmExternalSubmission: (trackingCode, payload) =>
    apiClient.post(`/complaints/${encodeURIComponent(trackingCode)}/external-confirmation`, payload),
};
