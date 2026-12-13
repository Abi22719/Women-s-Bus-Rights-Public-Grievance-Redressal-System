import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LockKeyhole, ShieldCheck } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { DatabaseStatusBadge } from '../components/common/DatabaseStatusBadge';
import { Alert, Button, Card, Input, PasswordInput } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { translateApiError } from '../i18n/errorTranslator';
import { useTranslation } from '../i18n/useTranslation';
import './AuthPages.css';

export function LoginPage() {
  const { isAuthenticated, role: activeRole, login, authLoading } = useAuth();
  const { showToast } = useToast();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();

  const [identifier, setIdentifier] = useState(location.state?.email || '');
  const [password, setPassword] = useState('');

  const [rememberMe, setRememberMe] = useState(false);
  const [errorKeys, setErrorKeys] = useState({});
  const [apiError, setApiError] = useState('');
  const [showRegisterHint, setShowRegisterHint] = useState(false);
  const [showVerifyEmailOtp, setShowVerifyEmailOtp] = useState(false);
  const emailVerifiedNotice = Boolean(location.state?.emailVerified);

  useEffect(() => {
    if (!isAuthenticated || !activeRole) return;
    const fallbackPath = activeRole === 'admin' ? '/admin' : activeRole === 'officer' ? '/officer' : '/dashboard';
    const target = location.state?.from?.pathname || fallbackPath;
    navigate(target, { replace: true });
  }, [isAuthenticated, activeRole, location.state, navigate]);

  const finishAuthNavigation = (nextSession) => {
    const role = nextSession.user.role;
    showToast({
      variant: 'success',
      title: t('auth.toastSignedInTitle'),
      message: t('auth.toastSignedInMsg', { role: t(`roles.${role}`) }),
    });
    const fallbackPath = role === 'admin' ? '/admin' : role === 'officer' ? '/officer' : '/dashboard';
    const target = location.state?.from?.pathname || fallbackPath;
    navigate(target, { replace: true });
  };

  const handlePasswordSubmit = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    if (!identifier.trim()) nextErrors.identifier = 'auth.validation.identifierRequired';
    if (!password) nextErrors.password = 'auth.validation.passwordRequired';
    if (Object.keys(nextErrors).length > 0) {
      setErrorKeys(nextErrors);
      setApiError('');
      return;
    }

    setErrorKeys({});
    setApiError('');
    setShowRegisterHint(false);
    setShowVerifyEmailOtp(false);
    try {
      const nextSession = await login({
        identifier: identifier.trim(),
        password,
        rememberMe,
      });
      finishAuthNavigation(nextSession);
    } catch (err) {
      setApiError(translateApiError(err, t));
      if (err?.code === 'EMAIL_NOT_CONFIRMED') {
        setShowVerifyEmailOtp(true);
      } else if (
        err?.code === 'INVALID_CREDENTIALS' ||
        err?.code === 'NOT_FOUND' ||
        err?.code === 'ACCOUNT_NOT_REGISTERED'
      ) {
        setShowRegisterHint(true);
      }
    }
  };

  const handleGoToVerifyEmailOtp = () => {
    const email = identifier.trim().toLowerCase();
    try {
      if (email.includes('@')) {
        sessionStorage.setItem('wbr_pending_email_otp', email);
      }
    } catch {
      // Ignore storage errors
    }
    navigate(email.includes('@') ? `/verify-email?email=${encodeURIComponent(email)}` : '/verify-email', {
      state: email.includes('@') ? { email } : undefined,
    });
  };

  return (
    <div className="container auth-page-shell stack-lg">
      <PageHeader
        eyebrow={t('auth.loginEyebrow')}
        title={t('auth.loginTitle')}
        subtitle={t('auth.loginSubtitle')}
      />

      <Card
        title={t('auth.loginCardTitle')}
        subtitle={t('auth.loginSecurityNote')}
        headerActions={<LockKeyhole size={20} color="var(--color-primary)" aria-hidden="true" />}
        className="auth-card-premium"
      >
        <div className="stack-md">
          <DatabaseStatusBadge />

          {emailVerifiedNotice && (
            <Alert variant="success" title={t('auth.supabase.emailOtpVerifiedTitle')}>
              {t('auth.supabase.emailOtpVerifiedLoginBody')}
            </Alert>
          )}

          {apiError && (
            <Alert variant="danger" title={t('auth.loginErrTitle')}>
              <div className="stack-xs">
                <span>{apiError}</span>
                {showVerifyEmailOtp && (
                  <div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleGoToVerifyEmailOtp}
                    >
                      {t('auth.supabase.verifyEmailOtpAction')}
                    </Button>
                  </div>
                )}
                {showRegisterHint && (
                  <span style={{ fontSize: 'var(--text-sm)' }}>
                    {t('auth.needAccount')}{' '}
                    <Link to="/register" style={{ fontWeight: 700, textDecoration: 'underline' }}>
                      {t('auth.registerHere')}
                    </Link>
                  </span>
                )}
              </div>
            </Alert>
          )}

          <form onSubmit={handlePasswordSubmit} className="stack-md" noValidate>
            <Input
              label={t('auth.identifierLabel')}
              name="identifier"
              autoComplete="username"
              placeholder={t('auth.identifierPlaceholder')}
              value={identifier}
              onChange={(e) => {
                setIdentifier(e.target.value);
                setErrorKeys((p) => ({ ...p, identifier: '' }));
              }}
              error={errorKeys.identifier ? t(errorKeys.identifier) : ''}
              required
            />

            <PasswordInput
              label={t('auth.passwordLabel')}
              name="password"
              autoComplete="current-password"
              placeholder={t('auth.passwordPlaceholder')}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setErrorKeys((p) => ({ ...p, password: '' }));
              }}
              error={errorKeys.password ? t(errorKeys.password) : ''}
              required
            />

            <div className="auth-options-row">
              <label className="auth-checkbox">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                <span>{t('auth.rememberMeLabel')}</span>
              </label>

              <Link to="/forgot-password">{t('auth.forgotPasswordLink')}</Link>
            </div>

            <Button type="submit" variant="primary" size="lg" fullWidth loading={authLoading}>
              {t('auth.loginBtn')}
            </Button>
          </form>

          <p className="auth-divider-note">
            {t('auth.needAccount')} <Link to="/register">{t('auth.registerHere')}</Link>
          </p>
          <p className="auth-divider-note" style={{ marginTop: '-0.35rem' }}>
            {t('grievance.officerLinkPrompt')} <Link to="/officer/login">{t('grievance.officerLinkAction')}</Link>
          </p>
        </div>
      </Card>

      <Alert variant="info" title={t('auth.rbacNoticeTitle')}>
        <span className="cluster" style={{ gap: '6px' }}>
          <ShieldCheck size={16} aria-hidden="true" />
          <span>{t('auth.rbacNoticeBody')}</span>
        </span>
      </Alert>
    </div>
  );
}
