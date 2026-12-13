import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import {
  Alert,
  Button,
  Card,
  Input,
  PasswordInput,
  PasswordStrengthMeter,
  evaluatePasswordStrength,
} from '../components/ui';
import { useToast } from '../context/ToastContext';
import { translateApiError } from '../i18n/errorTranslator';
import { useTranslation } from '../i18n/useTranslation';
import { authService } from '../services/authService';
import './AuthPages.css';

export function ResetPasswordPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const { t } = useTranslation();

  const [token, setToken] = useState(searchParams.get('token') || '');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorKeys, setErrorKeys] = useState({});
  const [apiError, setApiError] = useState('');

  const handleSubmit = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    if (!token.trim()) nextErrors.token = 'auth.validation.resetTokenRequired';
    if (evaluatePasswordStrength(password).score < 5) {
      nextErrors.password = 'auth.validation.passwordWeak';
    }
    if (password !== confirmPassword) {
      nextErrors.confirmPassword = 'auth.validation.passwordMismatch';
    }
    if (Object.keys(nextErrors).length > 0) {
      setErrorKeys(nextErrors);
      setApiError('');
      return;
    }

    setLoading(true);
    setErrorKeys({});
    setApiError('');
    try {
      await authService.resetPassword({
        token: token.trim(),
        password,
        confirm_password: confirmPassword,
      });
      showToast({
        variant: 'success',
        title: t('auth.resetSuccessTitle'),
        message: t('auth.resetSuccessBody'),
      });
      navigate('/login', { replace: true });
    } catch (err) {
      setApiError(translateApiError(err, t));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container auth-page-shell stack-lg">
      <PageHeader
        eyebrow={t('auth.resetEyebrow')}
        title={t('auth.resetTitle')}
        subtitle={t('auth.resetSubtitle')}
      />

      <Card
        title={t('auth.resetCardTitle')}
        headerActions={<ShieldCheck size={20} color="var(--color-primary)" aria-hidden="true" />}
        className="auth-card-premium"
      >
        <form onSubmit={handleSubmit} className="stack-md" noValidate>
          {apiError && (
            <Alert variant="danger" title={t('auth.resetErrTitle')}>
              {apiError}
            </Alert>
          )}

          <Input
            label={t('auth.resetTokenLabel')}
            value={token}
            onChange={(e) => {
              setToken(e.target.value);
              setErrorKeys((p) => ({ ...p, token: '' }));
            }}
            placeholder={t('auth.resetTokenPlaceholder')}
            error={errorKeys.token ? t(errorKeys.token) : ''}
            required
          />

          <PasswordInput
            label={t('auth.newPasswordLabel')}
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setErrorKeys((p) => ({ ...p, password: '' }));
            }}
            placeholder={t('auth.passwordPlaceholder')}
            error={errorKeys.password ? t(errorKeys.password) : ''}
            required
          />

          <PasswordStrengthMeter password={password} />

          <PasswordInput
            label={t('auth.confirmPasswordLabel')}
            value={confirmPassword}
            onChange={(e) => {
              setConfirmPassword(e.target.value);
              setErrorKeys((p) => ({ ...p, confirmPassword: '' }));
            }}
            placeholder={t('auth.confirmPasswordPlaceholder')}
            error={errorKeys.confirmPassword ? t(errorKeys.confirmPassword) : ''}
            required
          />

          <Button type="submit" variant="primary" size="lg" fullWidth loading={loading}>
            {t('auth.resetSubmitBtn')}
          </Button>

          <p className="auth-divider-note">
            <Link to="/login">{t('auth.backToLogin')}</Link>
          </p>
        </form>
      </Card>
    </div>
  );
}
