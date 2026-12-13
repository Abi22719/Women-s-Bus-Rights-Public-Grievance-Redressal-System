import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { MailCheck, RefreshCw, ShieldCheck } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { DatabaseStatusBadge } from '../components/common/DatabaseStatusBadge';
import { Alert, Button, Card, Input } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { translateApiError } from '../i18n/errorTranslator';
import { useTranslation } from '../i18n/useTranslation';
import './AuthPages.css';

const PENDING_EMAIL_KEY = 'wbr_pending_email_otp';

function readPendingEmail(stateEmail, queryEmail) {
  const direct = (stateEmail || queryEmail || '').trim();
  if (direct) return direct;
  try {
    return (sessionStorage.getItem(PENDING_EMAIL_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function VerifyEmailOtpPage() {
  const { isAuthenticated, role: activeRole, verifySupabaseEmailOtp, resendSupabaseEmailOtp, authLoading } = useAuth();
  const { showToast } = useToast();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const initialEmail = readPendingEmail(location.state?.email, searchParams.get('email'));
  const cameFromSignup = Boolean(location.state?.otpSent);

  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState('');
  const [resending, setResending] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(cameFromSignup && initialEmail ? 60 : 0);
  const [errorKeys, setErrorKeys] = useState({});
  const [apiError, setApiError] = useState('');
  const [successMessage, setSuccessMessage] = useState(
    cameFromSignup && initialEmail
      ? t('auth.supabase.emailOtpSentBody', { email: initialEmail })
      : ''
  );

  useEffect(() => {
    if (!isAuthenticated || !activeRole) return;
    const target = activeRole === 'admin' ? '/admin' : activeRole === 'officer' ? '/officer' : '/dashboard';
    navigate(target, { replace: true });
  }, [isAuthenticated, activeRole, navigate]);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = setTimeout(() => setResendCooldown((sec) => Math.max(0, sec - 1)), 1000);
    return () => clearTimeout(timer);
  }, [resendCooldown]);

  const handleVerifySubmit = async (event) => {
    event.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    const cleanOtp = otp.trim();
    const nextErrors = {};

    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      nextErrors.email = 'auth.validation.emailInvalid';
    }
    if (!/^\d{6,8}$/.test(cleanOtp)) {
      nextErrors.otp = 'auth.supabase.emailOtpFormat';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrorKeys(nextErrors);
      setApiError('');
      return;
    }

    setErrorKeys({});
    setApiError('');
    setSuccessMessage('');

    try {
      const result = await verifySupabaseEmailOtp({ email: cleanEmail, token: cleanOtp });
      try {
        sessionStorage.removeItem(PENDING_EMAIL_KEY);
      } catch {
        // Ignore storage errors
      }
      const verifiedMsg = result?.session
        ? t('auth.supabase.emailOtpVerifiedDashboardBody')
        : t('auth.supabase.emailOtpVerifiedLoginBody');
      setSuccessMessage(verifiedMsg);
      showToast({
        variant: 'success',
        title: t('auth.supabase.emailOtpVerifiedTitle'),
        message: verifiedMsg,
      });

      if (result?.redirectTo === '/login') {
        navigate('/login', {
          replace: true,
          state: { emailVerified: true, email: cleanEmail },
        });
      } else {
        navigate(result?.redirectTo || '/dashboard', { replace: true });
      }
    } catch (err) {
      setApiError(translateApiError(err, t));
    }
  };

  const handleResendOtp = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorKeys((prev) => ({ ...prev, email: 'auth.validation.emailInvalid' }));
      setApiError('');
      return;
    }
    if (resendCooldown > 0 || resending) return;

    setResending(true);
    setApiError('');
    setErrorKeys((prev) => ({ ...prev, email: '', otp: '' }));

    try {
      await resendSupabaseEmailOtp(cleanEmail);
      try {
        sessionStorage.setItem(PENDING_EMAIL_KEY, cleanEmail);
      } catch {
        // Ignore storage errors
      }
      setResendCooldown(60);
      const sentMsg = t('auth.supabase.resendOtpToastBody', { email: cleanEmail });
      setSuccessMessage(sentMsg);
      showToast({
        variant: 'info',
        title: t('auth.supabase.resendOtpToastTitle'),
        message: sentMsg,
      });
    } catch (err) {
      setApiError(translateApiError(err, t));
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="container auth-page-shell stack-lg">
      <PageHeader
        eyebrow={t('auth.supabase.verifyPageEyebrow')}
        title={t('auth.supabase.verifyPageTitle')}
        subtitle={t('auth.supabase.verifyPageSubtitle')}
      />

      <Card
        title={t('auth.supabase.verifyCardTitle')}
        subtitle={t('auth.supabase.verifyCardSubtitle')}
        headerActions={<MailCheck size={20} color="var(--color-primary)" aria-hidden="true" />}
        className="auth-card-premium"
      >
        <form onSubmit={handleVerifySubmit} className="stack-md" noValidate>
          <DatabaseStatusBadge />

          {successMessage && (
            <Alert variant="success" title={t('auth.supabase.emailOtpSentTitle')}>
              {successMessage}
            </Alert>
          )}

          {apiError && (
            <Alert variant="danger" title={t('auth.supabase.verifyErrorTitle')}>
              {apiError}
            </Alert>
          )}

          <Input
            label={t('auth.emailLabel')}
            name="email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              setErrorKeys((prev) => ({ ...prev, email: '' }));
            }}
            placeholder={t('auth.emailPlaceholder')}
            error={errorKeys.email ? t(errorKeys.email) : ''}
            required
          />

          <div className="auth-otp-box">
            <Input
              label={t('auth.supabase.emailOtpLabel')}
              name="otp_code"
              inputMode="numeric"
              maxLength={8}
              autoComplete="one-time-code"
              value={otp}
              onChange={(e) => {
                setOtp(e.target.value.replace(/\D/g, '').slice(0, 8));
                setErrorKeys((prev) => ({ ...prev, otp: '' }));
              }}
              placeholder={t('auth.supabase.emailOtpPlaceholder')}
              helperText={t('auth.supabase.emailOtpHelper')}
              error={errorKeys.otp ? t(errorKeys.otp) : ''}
              required
            />

            <div className="auth-options-row">
              <Button
                type="button"
                variant="outline"
                size="sm"
                leftIcon={<RefreshCw size={15} />}
                onClick={handleResendOtp}
                loading={resending}
                disabled={resendCooldown > 0 || authLoading}
              >
                {resendCooldown > 0
                  ? t('auth.supabase.resendOtpWait', { sec: resendCooldown })
                  : t('auth.supabase.resendOtpBtn')}
              </Button>

              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-secondary)', fontWeight: 600 }}>
                {t('auth.supabase.verifySecurityNote')}
              </span>
            </div>
          </div>

          <Button type="submit" variant="primary" size="lg" fullWidth loading={authLoading}>
            {t('auth.supabase.verifyOtpBtn')}
          </Button>

          <p className="auth-divider-note">
            <Link to="/register">{t('auth.backToRegister')}</Link>
            {' • '}
            <Link to="/login">{t('auth.signInHere')}</Link>
          </p>
        </form>
      </Card>

      <Alert variant="info" title={t('auth.supabase.verifyNoticeTitle')}>
        <span className="cluster" style={{ gap: '6px' }}>
          <ShieldCheck size={16} aria-hidden="true" />
          <span>{t('auth.supabase.verifyNoticeBody')}</span>
        </span>
      </Alert>
    </div>
  );
}
