import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App, { AppRoutes } from '../App';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';

function renderRoute(initialEntry = '/') {
  return render(
    <AccessibilityProvider>
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </AccessibilityProvider>
  );
}

describe('Module 18 — Error Pages, Privacy Controls & Bilingual Responsive Layouts', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: 1024 });
    Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: 768 });
  });

  it('renders all 7 required error pages in English and Tamil (தமிழ்)', () => {
    const variants = [
      { path: '/error/server-unavailable', enText: 'Server Temporarily Unavailable', taText: 'சேவையகம் தற்காலிகமாக கிடைக்கவில்லை' },
      { path: '/error/database-unavailable', enText: 'Database Connection Unavailable', taText: 'தரவுத்தள இணைப்பு துண்டிக்கப்பட்டுள்ளது' },
      { path: '/error/invalid-input', enText: 'Invalid or Incomplete Input', taText: 'தவறான அல்லது முழுமையற்ற உள்ளீடு' },
      { path: '/error/upload-failure', enText: 'Evidence Upload Failed', taText: 'ஆதாரம் பதிவேற்றம் தோல்வியடைந்தது' },
      { path: '/unauthorized', enText: 'Unauthorized Access', taText: 'அனுமதியற்ற அணுகல்' },
      { path: '/error/missing-complaint', enText: 'Complaint Reference Not Found', taText: 'புகார் எண் கிடைக்கவில்லை' },
      { path: '/error/network-offline', enText: 'Network Connection Interrupted', taText: 'இணைய இணைப்பு துண்டிக்கப்பட்டது' },
    ];

    for (const item of variants) {
      localStorage.setItem('wbr_language', 'en');
      const enRender = renderRoute(item.path);
      expect(screen.getByRole('heading', { name: item.enText })).toBeInTheDocument();
      enRender.unmount();

      localStorage.setItem('wbr_language', 'ta');
      const taRender = renderRoute(item.path);
      expect(screen.getByRole('heading', { name: item.taText })).toBeInTheDocument();
      taRender.unmount();
    }
  });

  it('shows live offline recovery banner when network disconnects and hides when online', () => {
    renderRoute('/');
    expect(screen.queryByText(/You are currently offline/i)).not.toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByText(/You are currently offline/i)).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByText(/You are currently offline/i)).not.toBeInTheDocument();
  });

  it('displays full privacy retention/deletion policy and supports Passenger data export & deletion request', async () => {
    localStorage.setItem(
      'wbr_auth_session',
      JSON.stringify({
        token: 'tok-passenger',
        user: { id: 10, full_name: 'Kala Passenger', role: 'citizen', preferred_language: 'en' },
      })
    );

    const privacyView = renderRoute('/privacy');
    expect(screen.getByText(/Data Retention Schedule/i)).toBeInTheDocument();
    expect(screen.getByText(/User Access & Deletion Rights/i)).toBeInTheDocument();
    privacyView.unmount();

    const fetchMock = vi.fn((url, opts = {}) => {
      const target = String(url);
      if (target.includes('/auth/me')) {
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () =>
            Promise.resolve({
              success: true,
              data: { user: { id: 10, full_name: 'Kala Passenger', role: 'citizen', preferred_language: 'en' } },
            }),
        });
      }
      if (target.includes('/passenger/profile')) {
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () =>
            Promise.resolve({
              success: true,
              data: { profile: { id: 10, full_name: 'Kala Passenger', phone: '9876543210', email: 'kala@example.org', preferred_language: 'en' } },
            }),
        });
      }
      if (target.includes('/passenger/privacy/deletion-request') && opts.method === 'POST') {
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () =>
            Promise.resolve({
              success: true,
              data: { request: { id: 1, request_type: 'account_deletion', status: 'pending_review' } },
            }),
        });
      }
      if (target.includes('/passenger/privacy/deletion-request')) {
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () => Promise.resolve({ success: true, data: { requests: [] } }),
        });
      }
      if (target.includes('/passenger/privacy/export')) {
        return Promise.resolve({
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () => Promise.resolve({ success: true, data: { export: { profile: { full_name: 'Kala Passenger' } } } }),
        });
      }
      return Promise.resolve({
        ok: true,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () => Promise.resolve({ success: true, data: {} }),
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    renderRoute('/dashboard/profile');

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Download My Data/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Download My Data/i }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining('/passenger/privacy/export'), expect.anything());
    });

    fireEvent.click(screen.getByRole('button', { name: /Submit Deletion Request/i }));
    await waitFor(() => {
      expect(screen.getByText(/Pending privacy review/i)).toBeInTheDocument();
    });
  });

  it('renders responsive homepage cleanly across Android, iPhone, Tablet, Laptop, and Desktop viewports in EN & தமிழ்', () => {
    const viewports = [
      { label: 'Android phone', width: 360, height: 800, lang: 'en' },
      { label: 'iPhone', width: 390, height: 844, lang: 'ta' },
      { label: 'Tablet', width: 768, height: 1024, lang: 'en' },
      { label: 'Laptop', width: 1280, height: 800, lang: 'ta' },
      { label: 'Desktop', width: 1440, height: 900, lang: 'en' },
    ];

    for (const vp of viewports) {
      localStorage.setItem('wbr_language', vp.lang);
      Object.defineProperty(window, 'innerWidth', { writable: true, configurable: true, value: vp.width });
      Object.defineProperty(window, 'innerHeight', { writable: true, configurable: true, value: vp.height });
      window.dispatchEvent(new Event('resize'));

      const view = render(<App />);
      expect(document.querySelector('header')).toBeInTheDocument();
      expect(document.querySelector('main#main-content')).toBeInTheDocument();
      expect(document.querySelector('footer')).toBeInTheDocument();
      view.unmount();
    }
  });
});
