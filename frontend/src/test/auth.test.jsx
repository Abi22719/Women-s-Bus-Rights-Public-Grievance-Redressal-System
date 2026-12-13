import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AccessibilityProvider } from '../context/AccessibilityContext';
import { AuthProvider } from '../context/AuthContext';
import { ToastProvider } from '../context/ToastContext';
import { AppRoutes } from '../App';

function renderAuthRoute(route) {
  return render(
    <AccessibilityProvider>
      <ToastProvider>
        <AuthProvider>
          <MemoryRouter initialEntries={[route]}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </ToastProvider>
    </AccessibilityProvider>
  );
}

describe('Module 4 Updated — Mandatory Mobile + OTP Registration, Login & Verification', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('validates registration fields without Mobile + OTP Sign Up, renders password strength meter, and toggles password visibility', async () => {
    global.fetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () =>
          Promise.resolve({
            success: true,
            data: { connected: true, status: 'connected', available: true, database_type: 'MySQL' },
          }),
      })
    );

    renderAuthRoute('/register');

    expect(screen.queryByRole('tab', { name: /Mobile \+ OTP Sign Up/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Send Verification OTP/i })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Create Passenger Account/i }));
    expect(screen.getByText(/Please enter your full name/i)).toBeInTheDocument();
    expect(screen.getByText(/Please enter a valid email address/i)).toBeInTheDocument();
    expect(screen.getByText(/Please consent to the Privacy Policy/i)).toBeInTheDocument();

    const pwInput = screen.getByLabelText(/^Password/i);
    fireEvent.change(pwInput, { target: { value: 'weak' } });
    expect(screen.getByText('Weak')).toBeInTheDocument();

    fireEvent.change(pwInput, { target: { value: 'StrongPass@123' } });
    expect(screen.getByText('Strong')).toBeInTheDocument();

    const toggleButtons = screen.getAllByRole('button', { name: /Show password/i });
    fireEvent.click(toggleButtons[0]);
    expect(pwInput).toHaveAttribute('type', 'text');
  });

  it('supports Password Sign In and forgot/reset password flow', async () => {
    global.fetch = vi.fn((url) => {
      const target = String(url);
      if (target.includes('/auth/forgot-password')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () => Promise.resolve({ success: true, data: { accepted: true, dev_reset_token: 'tok-abc' } }),
        });
      }
      if (target.includes('/passenger/overview')) {
        return Promise.resolve({
          ok: true,
          headers: { get: () => 'application/json' },
          json: () => Promise.resolve({ success: true, data: { stats: {}, recent_complaints: [] } }),
        });
      }
      return Promise.resolve({
        ok: true,
        headers: { get: () => 'application/json' },
        json: () =>
          Promise.resolve({
            success: true,
            data: { user: { id: 2, full_name: 'Meenakshi', role: 'officer', phone_verified: true }, token: 'tok-xyz' },
          }),
      });
    });

    // Password Sign In + Forgot password (Mobile + OTP login tab removed)
    localStorage.clear();
    const { unmount } = renderAuthRoute('/login');
    expect(screen.queryByRole('tab', { name: /Mobile \+ OTP Sign In/i })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Forgot password\?/i })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Mobile Number or Email/i), {
      target: { value: '9840044556' },
    });
    const pwField = screen.getByLabelText(/^Password/i);
    fireEvent.change(pwField, { target: { value: 'Officer@1234' } });
    fireEvent.click(screen.getByLabelText(/Remember me for 14 days/i));
    fireEvent.click(screen.getByRole('button', { name: /^Sign In$/i }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining('/auth/login'),
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            identifier: '9840044556',
            password: 'Officer@1234',
            remember_me: true,
          }),
        })
      );
    });
    unmount();

    // Forgot password -> Reset link preview
    renderAuthRoute('/forgot-password');
    fireEvent.change(screen.getByLabelText(/Mobile Number or Email/i), { target: { value: '9840044556' } });
    fireEvent.click(screen.getByRole('button', { name: /Send Reset Instructions/i }));

    expect(await screen.findByText(/Development preview: Proceed to Reset Password/i)).toBeInTheDocument();
  });

  it('displays verified database connection status only after live check and surfaces real DB error codes', async () => {
    global.fetch = vi.fn((url) => {
      if (String(url).includes('/api/health/database')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                connected: true,
                status: 'connected',
                available: true,
                database_type: 'MySQL',
                last_successful_check: '2026-12-06T05:00:00Z',
              },
            }),
        });
      }
      return Promise.resolve({
        ok: false,
        status: 503,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () =>
          Promise.resolve({
            success: false,
            error: {
              code: 'DATABASE_ERROR',
              message: 'MySQL database server is unreachable.',
              details: { category: 'DB_SERVER_UNREACHABLE' },
            },
          }),
      });
    });

    const connectedView = renderAuthRoute('/login');
    expect(await screen.findByText(/Database Connected \(MySQL\)/i)).toBeInTheDocument();
    connectedView.unmount();

    global.fetch = vi.fn((url) => {
      if (String(url).includes('/api/health/database')) {
        return Promise.resolve({
          ok: false,
          status: 503,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () =>
            Promise.resolve({
              success: false,
              data: {
                connected: false,
                status: 'disconnected',
                available: false,
                database_type: 'MySQL',
                error: {
                  code: 'DB_SERVER_UNREACHABLE',
                  message: 'MySQL database server is unreachable.',
                },
              },
            }),
        });
      }
      return Promise.resolve({
        ok: false,
        status: 503,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () =>
          Promise.resolve({
            success: false,
            error: {
              code: 'DATABASE_ERROR',
              message: 'MySQL database server is unreachable.',
              details: { category: 'DB_SERVER_UNREACHABLE' },
            },
          }),
      });
    });

    renderAuthRoute('/login');
    expect(await screen.findByText(/Database Disconnected/i)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Mobile Number or Email/i), { target: { value: '9840077889' } });
    fireEvent.change(screen.getByLabelText(/^Password/i), { target: { value: 'Citizen@1234' } });
    fireEvent.click(screen.getByRole('button', { name: /^Sign In$/i }));
    expect(await screen.findByText(/Database server is unreachable\. Please ensure MySQL service is started\./i)).toBeInTheDocument();
  });

  it('shows unregistered-account guidance and registration link on credential 401 errors', async () => {
    global.fetch = vi.fn((url) => {
      const target = String(url);
      if (target.includes('/api/health/database')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () =>
            Promise.resolve({
              success: true,
              data: { connected: true, status: 'connected', available: true, database_type: 'MySQL' },
            }),
        });
      }
      return Promise.resolve({
        ok: false,
        status: 401,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () =>
          Promise.resolve({
            success: false,
            error: {
              code: 'INVALID_CREDENTIALS',
              message: 'Invalid mobile number/email or password.',
            },
          }),
      });
    });

    renderAuthRoute('/login');
    fireEvent.change(screen.getByLabelText(/Mobile Number or Email/i), { target: { value: 'unregistered@example.com' } });
    fireEvent.change(screen.getByLabelText(/^Password/i), { target: { value: 'SomePass@123' } });
    fireEvent.click(screen.getByRole('button', { name: /^Sign In$/i }));

    expect(await screen.findByText(/Invalid mobile number\/email or password\./i)).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Create an account/i }).length).toBeGreaterThanOrEqual(2);
  });

  it('never speaks passwords or OTPs aloud and recognizes bilingual auth voice navigation commands', async () => {
    const { isSensitiveAuthSpeech, speakVoicePrompt } = await import('../services/voiceEngine');
    const { matchVoiceNavCommand } = await import('../data/voiceQuestions');

    const speakMock = vi.fn();
    Object.defineProperty(window, 'speechSynthesis', {
      writable: true,
      configurable: true,
      value: { cancel: vi.fn(), speak: speakMock, getVoices: () => [] },
    });
    window.SpeechSynthesisUtterance = function Utterance(text) {
      this.text = text;
    };

    expect(isSensitiveAuthSpeech('Password: MySecret@123')).toBe(true);
    expect(isSensitiveAuthSpeech('OTP: 482910')).toBe(true);
    expect(isSensitiveAuthSpeech('654321')).toBe(true);
    expect(speakVoicePrompt('OTP: 482910', 'en-IN')).toBe(false);
    expect(speakVoicePrompt('Password: Secret@123', 'en-IN')).toBe(false);
    expect(speakMock).not.toHaveBeenCalled();

    expect(matchVoiceNavCommand('open login')).toBe('open_login');
    expect(matchVoiceNavCommand('உள்நுழை')).toBe('open_login');
    expect(matchVoiceNavCommand('create account')).toBe('open_register');
    expect(matchVoiceNavCommand('பதிவு செய்')).toBe('open_register');
    expect(matchVoiceNavCommand('forgot password')).toBe('open_forgot_password');
    expect(matchVoiceNavCommand('கடவுச்சொல் மறந்துவிட்டதா')).toBe('open_forgot_password');
  });

  it('surfaces Module 4 specific messages for inactive accounts, invalid/expired OTP, and duplicate phone', async () => {
    const { translateApiError } = await import('../i18n/errorTranslator');
    const { en } = await import('../i18n/en');
    const lookup = (k) => k.split('.').reduce((acc, part) => acc?.[part], en) || k;

    expect(translateApiError({ code: 'ACCOUNT_NOT_REGISTERED' }, lookup)).toMatch(/Account not registered/i);
    expect(translateApiError({ code: 'ACCOUNT_INACTIVE' }, lookup)).toMatch(/Account is inactive/i);
    expect(translateApiError({ code: 'VALIDATION_ERROR', details: [{ code: 'INVALID_OTP' }] }, lookup)).toMatch(
      /Invalid OTP/i
    );
    expect(translateApiError({ code: 'VALIDATION_ERROR', details: [{ code: 'EXPIRED_OTP' }] }, lookup)).toMatch(
      /Expired OTP/i
    );
    expect(translateApiError({ code: 'CONFLICT', details: { code: 'DUPLICATE_PHONE' } }, lookup)).toMatch(
      /already registered/i
    );
    expect(translateApiError({ code: 'NETWORK_ERROR' }, lookup)).toMatch(/Network error/i);
  });

  it('supports Supabase Email + Password signup -> /verify-email OTP verification (type: signup) -> dashboard redirect', async () => {
    const { supabase } = await import('../services/supabaseClient');
    const signUpSpy = vi.spyOn(supabase.auth, 'signUp').mockResolvedValue({
      data: { user: { id: 'sb-u-1', email: 'citizen.sb@example.com', identities: [{ id: '1' }] }, session: null },
      error: null,
    });
    const verifyOtpSpy = vi
      .spyOn(supabase.auth, 'verifyOtp')
      .mockResolvedValueOnce({
        data: { user: null, session: null },
        error: { message: 'Token has expired or is invalid' },
      })
      .mockResolvedValueOnce({
        data: {
          user: { id: 'sb-u-1', email: 'citizen.sb@example.com' },
          session: { access_token: 'sb-verified-access-token' },
        },
        error: null,
      });

    global.fetch = vi.fn((url) => {
      const target = String(url);
      if (target.includes('/api/health/database')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () =>
            Promise.resolve({
              success: true,
              data: { connected: true, status: 'connected', available: true, database_type: 'MySQL' },
            }),
        });
      }
      if (target.includes('/auth/supabase-exchange')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () =>
            Promise.resolve({
              success: true,
              data: {
                token: 'portal-session-tok',
                user: {
                  id: 99,
                  full_name: 'Arokkiya Abi',
                  email: 'citizen.sb@example.com',
                  role: 'citizen',
                  preferred_language: 'en',
                },
              },
            }),
        });
      }
      if (target.includes('/passenger/overview')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: () => Promise.resolve({ success: true, data: { stats: {}, recent_complaints: [] } }),
        });
      }
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () => Promise.resolve({ success: true, data: {} }),
      });
    });

    renderAuthRoute('/register');

    fireEvent.change(screen.getByLabelText(/Full Name/i), { target: { value: 'Arokkiya Abi' } });
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'citizen.sb@example.com' } });
    fireEvent.change(screen.getByLabelText(/^Password/i), { target: { value: 'StrongPass@123' } });
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), { target: { value: 'StrongPass@123' } });
    fireEvent.click(screen.getByLabelText(/I have read and agree to the/i));
    fireEvent.click(screen.getByRole('button', { name: /Create Passenger Account/i }));

    // Redirects cleanly to /verify-email OTP page with email pre-filled and 60s countdown active
    expect(await screen.findByRole('heading', { name: /Verify Your Email with OTP/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Email Address/i)).toHaveValue('citizen.sb@example.com');
    expect(screen.getByRole('button', { name: /Resend OTP in 60s/i })).toBeDisabled();

    expect(signUpSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        email: 'citizen.sb@example.com',
        password: 'StrongPass@123',
      })
    );
    expect(signUpSpy.mock.calls[0][0].options?.emailRedirectTo).toBeUndefined();

    // First attempt with wrong OTP shows clean error message
    fireEvent.change(screen.getByLabelText(/Email Verification OTP/i), { target: { value: '111111' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify OTP/i }));
    expect(await screen.findByText(/Expired OTP/i)).toBeInTheDocument();

    // Valid OTP calls supabase.auth.verifyOtp with type: 'signup', exchanges session, and navigates to /dashboard
    fireEvent.change(screen.getByLabelText(/Email Verification OTP/i), { target: { value: '654321' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify OTP/i }));

    await waitFor(() => {
      expect(verifyOtpSpy).toHaveBeenLastCalledWith({
        email: 'citizen.sb@example.com',
        token: '654321',
        type: 'signup',
      });
    });

    expect(await screen.findByRole('heading', { name: /Welcome, Arokkiya Abi/i })).toBeInTheDocument();

    signUpSpy.mockRestore();
    verifyOtpSpy.mockRestore();
  });

  it('supports direct /verify-email resend with 60s countdown and login redirect when session is not auto-issued', async () => {
    const { supabase } = await import('../services/supabaseClient');
    const resendSpy = vi.spyOn(supabase.auth, 'resend').mockResolvedValue({ data: {}, error: null });
    const verifyOtpSpy = vi.spyOn(supabase.auth, 'verifyOtp').mockResolvedValue({
      data: { user: { id: 'sb-u-2', email: 'direct.otp@example.com' }, session: null },
      error: null,
    });

    global.fetch = vi.fn(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () =>
          Promise.resolve({
            success: true,
            data: { connected: true, status: 'connected', available: true, database_type: 'MySQL' },
          }),
      })
    );

    renderAuthRoute('/verify-email');
    fireEvent.change(screen.getByLabelText(/Email Address/i), { target: { value: 'direct.otp@example.com' } });

    const resendBtn = screen.getByRole('button', { name: /^Resend OTP$/i });
    fireEvent.click(resendBtn);

    await waitFor(() => {
      expect(resendSpy).toHaveBeenCalledWith({
        type: 'signup',
        email: 'direct.otp@example.com',
      });
    });
    expect(await screen.findByRole('button', { name: /Resend OTP in 60s/i })).toBeDisabled();
    expect((await screen.findAllByText(/A new verification OTP has been sent to direct\.otp@example\.com/i)).length).toBeGreaterThanOrEqual(1);

    fireEvent.change(screen.getByLabelText(/Email Verification OTP/i), { target: { value: '246810' } });
    fireEvent.click(screen.getByRole('button', { name: /Verify OTP/i }));

    await waitFor(() => {
      expect(verifyOtpSpy).toHaveBeenCalledWith({
        email: 'direct.otp@example.com',
        token: '246810',
        type: 'signup',
      });
    });

    expect((await screen.findAllByText(/Your email has been verified successfully\. Please sign in to continue\./i)).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText(/Mobile Number or Email/i)).toHaveValue('direct.otp@example.com');

    resendSpy.mockRestore();
    verifyOtpSpy.mockRestore();
  });
});
