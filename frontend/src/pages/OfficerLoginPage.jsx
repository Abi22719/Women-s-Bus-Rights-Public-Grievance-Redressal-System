import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LockKeyhole, ShieldCheck } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { DatabaseStatusBadge } from '../components/common/DatabaseStatusBadge';
import { Alert, Button, Card, Input, PasswordInput } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { translateApiError } from '../i18n/errorTranslator';
import { useTranslation } from '../i18n/useTranslation';
import './AuthPages.css';

export function OfficerLoginPage() {
  const { isAuthenticated, role: activeRole, login, logout, authLoading } = useAuth();
  const { showToast } = useToast();
  const { t } = useTranslation();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [errorKeys, setErrorKeys] = useState({});
  const [apiError, setApiError] = useState('');

  useEffect(() => {
    if (!isAuthenticated) return;
    if (activeRole === 'officer') {
      navigate('/officer', { replace: true });
    } else if (activeRole === 'admin') {
      navigate('/admin', { replace: true });
    }
  }, [isAuthenticated, activeRole, navigate]);

  const handleOfficerSubmit = async (event) => {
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
    try {
      const nextSession = await login({
        identifier: identifier.trim(),
        password,
        rememberMe,
      });
      const signedRole = nextSession?.user?.role;
      if (signedRole !== 'officer' && signedRole !== 'admin') {
        await logout();
        setApiError(t('grievance.officerRoleRejected'));
        return;
      }
      showToast({
        variant: 'success',
        title: t('auth.toastSignedInTitle'),
        message: t('auth.toastSignedInMsg', { role: t(`roles.${signedRole}`) }),
      });
      navigate(signedRole === 'admin' ? '/admin' : '/officer', { replace: true });
    } catch (err) {
      setApiError(translateApiError(err, t));
    }
  };

  return (
    <div className="container auth-page-shell stack-lg">
      <PageHeader
        eyebrow={t('grievance.officerLoginEyebrow')}
        title={t('grievance.officerLoginTitle')}
        subtitle={t('grievance.officerLoginSubtitle')}
      />

      <Card
        title={t('grievance.officerLoginCardTitle')}
        subtitle={t('grievance.officerLoginSecurityNote')}
        headerActions={<ShieldCheck size={20} color="var(--color-primary)" aria-hidden="true" />}
        className="auth-card-premium"
      >
        <div className="stack-md">
          <DatabaseStatusBadge />

          {apiError && (
            <Alert variant="danger" title={t('auth.loginErrTitle')}>
              {apiError}
            </Alert>
          )}

          <form onSubmit={handleOfficerSubmit} className="stack-md" noValidate>
            <Input
              label={t('auth.identifierLabel')}
              name="officer_identifier"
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
              name="officer_password"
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

            <Button type="submit" variant="primary" size="lg" fullWidth loading={authLoading} leftIcon={<LockKeyhole size={18} />}>
              {t('grievance.officerLoginTitle')}
            </Button>
          </form>

          <p className="auth-divider-note">
            {t('grievance.citizenLinkPrompt')} <Link to="/login">{t('grievance.citizenLinkAction')}</Link>
          </p>
        </div>
      </Card>
    </div>
  );
}
