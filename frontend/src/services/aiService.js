import { apiClient } from './apiClient';

export const aiService = {
  getStatus: () => apiClient.get('/ai/status'),
  previewTriage: (text) => apiClient.post('/ai/triage-preview', { text }),
};
