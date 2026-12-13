import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { authService } from '../services/authService';
import { isSupabaseConfigured, supabase } from '../services/supabaseClient';

const AuthContext = createContext(null);
const SESSION_KEY = 'wbr_auth_session';

function readStoredSession() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(readStoredSession);
  const [authLoading, setAuthLoading] = useState(false);
  const verifiedTokenRef = useRef('');

  const persistSession = useCallback((nextSession) => {
    setSession(nextSession);
    try {
      if (nextSession) {
        localStorage.setItem(SESSION_KEY, JSON.stringify(nextSession));
      } else {
        localStorage.removeItem(SESSION_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    const token = session?.token;
    if (!token) {
      verifiedTokenRef.current = '';
      return undefined;
    }
    if (verifiedTokenRef.current === token) return undefined;
    verifiedTokenRef.current = token;
    let active = true;
    authService
      .getCurrentActor()
      .then((res) => {
        if (!active) return;
        const freshUser = res?.data?.user;
        if (freshUser?.id) {
          persistSession({ token, user: freshUser });
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err?.status === 401 || err?.code === 'UNAUTHORIZED') {
          verifiedTokenRef.current = '';
          persistSession(null);
        }
      });
    return () => {
      active = false;
    };
  }, [session?.token, persistSession]);

  const exchangeSupabaseToken = useCallback(
    async (accessToken, rememberMe = false) => {
      const response = await authService.exchangeSupabaseSession(accessToken, rememberMe);
      const nextSession = {
        user: response.data.user,
        token: response.data.token,
        authProvider: 'supabase',
      };
      persistSession(nextSession);
      return nextSession;
    },
    [persistSession]
  );

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase?.auth) return undefined;
    let active = true;

    const syncFromSupabase = async (sbSession) => {
      if (!active || !sbSession?.access_token || session?.token) return;
      try {
        await exchangeSupabaseToken(sbSession.access_token, false);
      } catch {
        // Unconfirmed or offline sessions wait for explicit login
      }
    };

    supabase.auth
      .getSession()
      .then(({ data }) => syncFromSupabase(data?.session))
      .catch(() => {});

    const { data: subscriptionData } = supabase.auth.onAuthStateChange((event, nextSbSession) => {
      if (event === 'SIGNED_OUT') {
        if (session?.authProvider === 'supabase') {
          persistSession(null);
        }
        return;
      }
      if ((event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') && nextSbSession?.access_token && !session?.token) {
        syncFromSupabase(nextSbSession);
      }
    });

    return () => {
      active = false;
      subscriptionData?.subscription?.unsubscribe?.();
    };
  }, [session?.token, session?.authProvider, exchangeSupabaseToken, persistSession]);

  const registerPassenger = useCallback(
    async (payload) => {
      setAuthLoading(true);
      try {
        const response = await authService.register(payload);
        const nextSession = {
          user: response.data.user,
          token: response.data.token,
        };
        persistSession(nextSession);
        return nextSession;
      } finally {
        setAuthLoading(false);
      }
    },
    [persistSession]
  );

  const registerWithSupabase = useCallback(
    async ({ fullName, email, phone, password, preferredLanguage }) => {
      if (!isSupabaseConfigured || !supabase?.auth) {
        const err = new Error('Supabase Authentication is not configured.');
        err.code = 'SUPABASE_MISSING_CREDENTIALS';
        throw err;
      }
      setAuthLoading(true);
      try {
        const cleanEmail = (email || '').trim().toLowerCase();
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              full_name: fullName,
              preferred_language: preferredLanguage,
              ...(phone ? { phone } : {}),
            },
          },
        });
        if (error) {
          const authErr = new Error(error.message || 'Unable to register with Supabase Authentication.');
          if (/already registered/i.test(error.message)) {
            authErr.code = 'DUPLICATE_EMAIL';
          } else if (/rate limit|too many|security purposes/i.test(error.message)) {
            authErr.code = 'RATE_LIMITED';
          } else {
            authErr.code = 'SUPABASE_SIGNUP_FAILED';
          }
          throw authErr;
        }
        if (Array.isArray(data?.user?.identities) && data.user.identities.length === 0) {
          const dupErr = new Error('An account with this email address already exists.');
          dupErr.code = 'DUPLICATE_EMAIL';
          throw dupErr;
        }
        if (data?.session?.access_token) {
          const synced = await exchangeSupabaseToken(data.session.access_token, false);
          return { ...synced, needsEmailConfirmation: false };
        }
        return { user: null, token: null, needsEmailConfirmation: true, email: cleanEmail };
      } finally {
        setAuthLoading(false);
      }
    },
    [exchangeSupabaseToken]
  );

  const login = useCallback(
    async ({ identifier, password, rememberMe = false }) => {
      setAuthLoading(true);
      try {
        const trimmed = (identifier || '').trim();
        if (trimmed.includes('@') && isSupabaseConfigured && supabase?.auth) {
          try {
            const { data, error } = await supabase.auth.signInWithPassword({
              email: trimmed.toLowerCase(),
              password,
            });
            if (!error && data?.session?.access_token) {
              return await exchangeSupabaseToken(data.session.access_token, rememberMe);
            }
            if (error && /email not confirmed/i.test(error.message || '')) {
              const confirmErr = new Error(
                'Please verify your email address using the OTP sent to your inbox before signing in.'
              );
              confirmErr.code = 'EMAIL_NOT_CONFIRMED';
              throw confirmErr;
            }
          } catch (sbErr) {
            if (sbErr?.code === 'EMAIL_NOT_CONFIRMED') throw sbErr;
            // Fallback cleanly to local MySQL password auth (seeded accounts / offline tests)
          }
        }
        const response = await authService.login({
          identifier: trimmed,
          password,
          remember_me: rememberMe,
        });
        const nextSession = {
          user: response.data.user,
          token: response.data.token,
        };
        persistSession(nextSession);
        return nextSession;
      } finally {
        setAuthLoading(false);
      }
    },
    [persistSession, exchangeSupabaseToken]
  );

  const verifySupabaseEmailOtp = useCallback(
    async ({ email, token }) => {
      if (!isSupabaseConfigured || !supabase?.auth) {
        const err = new Error('Supabase Authentication is not configured.');
        err.code = 'SUPABASE_MISSING_CREDENTIALS';
        throw err;
      }
      setAuthLoading(true);
      try {
        const cleanEmail = (email || '').trim().toLowerCase();
        const cleanToken = (token || '').trim();
        const { data, error } = await supabase.auth.verifyOtp({
          email: cleanEmail,
          token: cleanToken,
          type: 'signup',
        });
        if (error) {
          const otpErr = new Error(error.message || 'Unable to verify email OTP.');
          if (/expired/i.test(error.message || '')) {
            otpErr.code = 'EXPIRED_OTP';
          } else if (/invalid|token|otp/i.test(error.message || '')) {
            otpErr.code = 'INVALID_OTP';
          } else if (/rate limit|too many/i.test(error.message || '')) {
            otpErr.code = 'RATE_LIMITED';
          } else {
            otpErr.code = 'SUPABASE_OTP_VERIFY_FAILED';
          }
          throw otpErr;
        }
        if (data?.session?.access_token) {
          const synced = await exchangeSupabaseToken(data.session.access_token, false);
          const role = synced?.user?.role;
          const redirectTo = role === 'admin' ? '/admin' : role === 'officer' ? '/officer' : '/dashboard';
          return { verified: true, session: synced, redirectTo };
        }
        return { verified: true, session: null, redirectTo: '/login' };
      } finally {
        setAuthLoading(false);
      }
    },
    [exchangeSupabaseToken]
  );

  const resendSupabaseEmailOtp = useCallback(async (email) => {
    if (!isSupabaseConfigured || !supabase?.auth) {
      const err = new Error('Supabase Authentication is not configured.');
      err.code = 'SUPABASE_MISSING_CREDENTIALS';
      throw err;
    }
    const cleanEmail = (email || '').trim().toLowerCase();
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: cleanEmail,
    });
    if (error) {
      const resendErr = new Error(error.message || 'Unable to resend verification OTP.');
      resendErr.code = /rate limit|too many|security purposes|only request/i.test(error.message || '')
        ? 'RATE_LIMITED'
        : 'SUPABASE_RESEND_FAILED';
      throw resendErr;
    }
    return { sent: true, email: cleanEmail };
  }, []);

  const loginWithOtp = useCallback(
    async ({ phone, otp, rememberMe = false }) => {
      setAuthLoading(true);
      try {
        const response = await authService.verifyOtp({
          phone,
          otp,
          purpose: 'login',
          remember_me: rememberMe,
        });
        const nextSession = {
          user: response.data.user,
          token: response.data.token,
        };
        persistSession(nextSession);
        return nextSession;
      } finally {
        setAuthLoading(false);
      }
    },
    [persistSession]
  );

  const logout = useCallback(async () => {
    try {
      await authService.logout();
    } catch {
      // Clear local session even if server logout call fails
    }
    try {
      if (isSupabaseConfigured && supabase?.auth) {
        await supabase.auth.signOut();
      }
    } catch {
      // Ignore Supabase client signOut errors
    } finally {
      persistSession(null);
    }
  }, [persistSession]);

  const updateUserProfile = useCallback(
    (partialUser) => {
      if (!session) return;
      persistSession({
        ...session,
        user: { ...session.user, ...partialUser },
      });
    },
    [session, persistSession]
  );

  const value = useMemo(
    () => ({
      user: session?.user || null,
      token: session?.token || null,
      isAuthenticated: Boolean(session?.user && session?.token),
      role: session?.user?.role || null,
      authLoading,
      registerPassenger,
      registerWithSupabase,
      verifySupabaseEmailOtp,
      resendSupabaseEmailOtp,
      resendSupabaseConfirmation: resendSupabaseEmailOtp,
      login,
      loginWithOtp,
      logout,
      updateUserProfile,
    }),
    [
      session,
      authLoading,
      registerPassenger,
      registerWithSupabase,
      verifySupabaseEmailOtp,
      resendSupabaseEmailOtp,
      login,
      loginWithOtp,
      logout,
      updateUserProfile,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
