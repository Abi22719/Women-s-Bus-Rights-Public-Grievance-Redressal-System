import { apiClient, getApiBaseUrl } from './apiClient';

function toQuery(params = {}) {
  const clean = Object.fromEntries(
    Object.entries(params).filter(([, val]) => val !== '' && val !== undefined && val !== null)
  );
  const qs = new URLSearchParams(clean).toString();
  return qs ? `?${qs}` : '';
}

export const analyticsService = {
  getOverview: (params = {}) => apiClient.get(`/analytics/overview${toQuery(params)}`),
  getDistrictRoutes: (district, params = {}) =>
    apiClient.get(`/analytics/district/${encodeURIComponent(district)}/routes${toQuery(params)}`),
  getCsvExportUrl: (params = {}) => `${getApiBaseUrl()}/analytics/export.csv${toQuery(params)}`,
};
