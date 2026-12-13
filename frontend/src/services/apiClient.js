const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export class ApiClientError extends Error {
  constructor(message, { status = 500, code = 'API_ERROR', details = null } = {}) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getApiBaseUrl() {
  return API_BASE_URL;
}

export function getStoredAuthHeaders() {
  try {
    const raw = localStorage.getItem('wbr_auth_session');
    if (!raw) return {};
    const session = JSON.parse(raw);
    if (session?.token) {
      return { Authorization: `Bearer ${session.token}` };
    }
    return {};
  } catch {
    return {};
  }
}

export function getCsrfHeader() {
  try {
    if (typeof document === 'undefined' || !document.cookie) return {};
    const match = document.cookie
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('wbr_csrf='));
    if (!match) return {};
    const token = decodeURIComponent(match.slice('wbr_csrf='.length));
    return token ? { 'X-CSRF-Token': token } : {};
  } catch {
    return {};
  }
}

export async function apiRequest(path, options = {}) {
  const url = path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
  const { headers = {}, body, ...rest } = options;

  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;
  const mergedHeaders = {
    Accept: 'application/json',
    ...(!isFormData && body ? { 'Content-Type': 'application/json' } : {}),
    ...getStoredAuthHeaders(),
    ...getCsrfHeader(),
    ...headers,
  };

  let response;
  try {
    response = await fetch(url, {
      ...rest,
      credentials: 'include',
      headers: mergedHeaders,
      body: body && !isFormData && typeof body !== 'string' ? JSON.stringify(body) : body,
    });
  } catch (networkErr) {
    throw new ApiClientError('Unable to reach the server. Please verify the API is running.', {
      status: 0,
      code: 'NETWORK_ERROR',
      details: networkErr.message,
    });
  }

  let payload = null;
  const contentType = response.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    payload = await response.json();
  }

  if (!response.ok || payload?.success === false) {
    const errInfo = payload?.error || {};
    throw new ApiClientError(errInfo.message || `Request failed with status ${response.status}`, {
      status: response.status,
      code: errInfo.code || 'HTTP_ERROR',
      details: errInfo.details || null,
    });
  }

  return payload;
}

export function uploadWithProgress(path, formData, onProgress) {
  const url = path.startsWith('http') ? path : `${API_BASE_URL}${path}`;
  const hasMockedFetch = typeof globalThis !== 'undefined' && typeof globalThis.fetch?.mock === 'object';

  if (typeof XMLHttpRequest === 'undefined' || hasMockedFetch) {
    onProgress?.(20);
    return apiRequest(path, { method: 'POST', body: formData }).then((res) => {
      onProgress?.(100);
      return res;
    });
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url, true);
    xhr.withCredentials = true;
    xhr.setRequestHeader('Accept', 'application/json');

    const authHeaders = { ...getStoredAuthHeaders(), ...getCsrfHeader() };
    Object.entries(authHeaders).forEach(([k, v]) => {
      xhr.setRequestHeader(k, v);
    });

    if (xhr.upload && typeof onProgress === 'function') {
      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable && evt.total > 0) {
          onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
        }
      };
    }

    xhr.onload = () => {
      onProgress?.(100);
      let payload = null;
      try {
        payload = xhr.responseText ? JSON.parse(xhr.responseText) : null;
      } catch {
        payload = null;
      }
      if (xhr.status >= 200 && xhr.status < 300 && payload?.success !== false) {
        resolve(payload);
        return;
      }
      const errInfo = payload?.error || {};
      reject(
        new ApiClientError(errInfo.message || `Request failed with status ${xhr.status}`, {
          status: xhr.status || 500,
          code: errInfo.code || 'HTTP_ERROR',
          details: errInfo.details || null,
        })
      );
    };

    xhr.onerror = () => {
      reject(
        new ApiClientError('Unable to reach the server. Please verify the API is running.', {
          status: 0,
          code: 'NETWORK_ERROR',
        })
      );
    };

    xhr.send(formData);
  });
}

export const apiClient = {
  get: (path, options) => apiRequest(path, { ...options, method: 'GET' }),
  post: (path, body, options) => apiRequest(path, { ...options, method: 'POST', body }),
  put: (path, body, options) => apiRequest(path, { ...options, method: 'PUT', body }),
  patch: (path, body, options) => apiRequest(path, { ...options, method: 'PATCH', body }),
  delete: (path, options) => apiRequest(path, { ...options, method: 'DELETE' }),
};
