import { apiClient } from './apiClient';

export const authService = {
  getDatabaseHealth: async () => {
    try {
      const response = await fetch('/api/health/database', {
        method: 'GET',
        headers: { Accept: 'application/json' },
        credentials: 'include',
      });
      const contentType = response.headers?.get?.('content-type') || '';
      const payload = contentType.includes('application/json') ? await response.json() : null;
      return {
        ok: response.ok,
        status: response.status,
        data: payload?.data || null,
        message: payload?.message || payload?.error?.message || '',
      };
    } catch {
      return {
        ok: false,
        status: 0,
        data: null,
        message: '',
      };
    }
  },
  getStatus: () => apiClient.get('/auth/status'),
  requestOtp: (phone, purpose = 'register') =>
    apiClient.post('/auth/otp/request', { phone, purpose }),
  verifyOtp: (payload) => apiClient.post('/auth/otp/verify', payload),
  register: (payload) => apiClient.post('/auth/register', payload),
  login: (payload) => apiClient.post('/auth/login', payload),
  exchangeSupabaseSession: (accessToken, rememberMe = false) =>
    apiClient.post('/auth/supabase-exchange', {
      access_token: accessToken,
      remember_me: rememberMe,
    }),
  logout: () => apiClient.post('/auth/logout', {}),
  getCurrentActor: () => apiClient.get('/auth/me'),
  forgotPassword: (identifier) => apiClient.post('/auth/forgot-password', { identifier }),
  resetPassword: (payload) => apiClient.post('/auth/reset-password', payload),
};
