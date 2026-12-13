import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { UserPlus } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { DatabaseStatusBadge } from '../components/common/DatabaseStatusBadge';
import {
  Alert,
  Button,
  Card,
  Dropdown,
  Input,
  PasswordInput,
  PasswordStrengthMeter,
  evaluatePasswordStrength,
} from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { translateApiError } from '../i18n/errorTranslator';
import { useTranslation } from '../i18n/useTranslation';
import './AuthPages.css';

export function RegisterPage() {
  const { language, setLanguage, t } = useTranslation();
  const { registerWithSupabase, authLoading } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [form, setForm] = useState({
    fullName: '',
    phone: searchParams.get('phone') || '',
    email: searchParams.get('email') || '',
    password: '',
    confirmPassword: '',
    preferredLanguage: language,
    privacyConsent: false,
  });

  const [errorKeys, setErrorKeys] = useState({});
  const [apiError, setApiError] = useState('');

  const languageOptions = [
    { value: 'en', label: t('common.english') },
    { value: 'ta', label: t('common.tamil') },
  ];

  const handleChange = (field) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrorKeys((prev) => ({ ...prev, [field]: '' }));
    if (field === 'preferredLanguage' && (value === 'en' || value === 'ta')) {
      setLanguage(value);
    }
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    const nextErrors = {};
    const digits = form.phone.replace(/[\s\-()+]/g, '');

    if (form.fullName.trim().length < 2) {
      nextErrors.fullName = 'auth.validation.nameMin';
    }
    if (!form.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) {
      nextErrors.email = 'auth.validation.emailInvalid';
    }
    if (form.phone.trim() && !/^\d{10,15}$/.test(digits)) {
      nextErrors.phone = 'auth.validation.phoneInvalid';
    }

    const { score } = evaluatePasswordStrength(form.password);
    if (score < 5) {
      nextErrors.password = 'auth.validation.passwordWeak';
    }
    if (form.password !== form.confirmPassword) {
      nextErrors.confirmPassword = 'auth.validation.passwordMismatch';
    }
    if (!form.privacyConsent) {
      nextErrors.privacyConsent = 'auth.validation.consentRequired';
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrorKeys(nextErrors);
      setApiError('');
      return;
    }

    setErrorKeys({});
    setApiError('');
    try {
      const res = await registerWithSupabase({
        fullName: form.fullName.trim(),
        email: form.email.trim().toLowerCase(),
        phone: form.phone.trim() || undefined,
        password: form.password,
        preferredLanguage: form.preferredLanguage,
      });
      if (res.needsEmailConfirmation) {
        try {
          sessionStorage.setItem('wbr_pending_email_otp', res.email);
        } catch {
          // Ignore storage errors
        }
        showToast({
          variant: 'info',
          title: t('auth.supabase.emailOtpSentTitle'),
          message: t('auth.supabase.emailOtpSentBody', { email: res.email }),
        });
        navigate(`/verify-email?email=${encodeURIComponent(res.email)}`, {
          state: { email: res.email, otpSent: true },
        });
        return;
      }
      showToast({
        variant: 'success',
        title: t('auth.toastRegisteredTitle'),
        message: t('auth.toastRegisteredMsg', { name: form.fullName.trim() }),
      });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setApiError(translateApiError(err, t));
    }
  };

  return (
    <div className="container auth-page-shell stack-lg">
      <PageHeader
        eyebrow={t('auth.registerEyebrow')}
        title={t('auth.registerTitle')}
        subtitle={t('auth.registerSubtitle')}
      />

      <Card
        title={t('auth.registerCardTitle')}
        subtitle={t('auth.supabase.emailSignUpIntro')}
        headerActions={<UserPlus size={20} color="var(--color-primary)" aria-hidden="true" />}
        className="auth-card-premium"
      >
        <form onSubmit={handleSubmit} className="stack-md" noValidate>
          <DatabaseStatusBadge />
          {apiError && (
            <Alert variant="danger" title={t('auth.registerNoticeTitle')}>
              {apiError}
            </Alert>
          )}

          <Input
            label={t('auth.fullNameLabel')}
            name="full_name"
            autoComplete="name"
            value={form.fullName}
            onChange={handleChange('fullName')}
            placeholder={t('auth.fullNamePlaceholder')}
            error={errorKeys.fullName ? t(errorKeys.fullName) : ''}
            required
          />

          <Input
            label={t('auth.phoneLabel')}
            name="phone"
            type="tel"
            autoComplete="tel"
            value={form.phone}
            onChange={handleChange('phone')}
            placeholder={t('auth.phonePlaceholder')}
            helperText={t('auth.phoneHelper')}
            error={errorKeys.phone ? t(errorKeys.phone) : ''}
          />

          <Input
            label={t('auth.emailLabel')}
            name="email"
            type="email"
            autoComplete="email"
            value={form.email}
            onChange={handleChange('email')}
            placeholder={t('auth.emailPlaceholder')}
            error={errorKeys.email ? t(errorKeys.email) : ''}
            required
          />

          <PasswordInput
            label={t('auth.passwordLabel')}
            name="password"
            autoComplete="new-password"
            value={form.password}
            onChange={handleChange('password')}
            placeholder={t('auth.passwordPlaceholder')}
            error={errorKeys.password ? t(errorKeys.password) : ''}
            required
          />

          <PasswordStrengthMeter password={form.password} />

          <PasswordInput
            label={t('auth.confirmPasswordLabel')}
            name="confirm_password"
            autoComplete="new-password"
            value={form.confirmPassword}
            onChange={handleChange('confirmPassword')}
            placeholder={t('auth.confirmPasswordPlaceholder')}
            error={errorKeys.confirmPassword ? t(errorKeys.confirmPassword) : ''}
            required
          />

          <Dropdown
            label={t('auth.preferredLangLabel')}
            name="preferred_language"
            value={form.preferredLanguage}
            onChange={handleChange('preferredLanguage')}
            options={languageOptions}
            required
          />

          <div className="ui-field">
            <label className="auth-checkbox">
              <input
                type="checkbox"
                checked={form.privacyConsent}
                onChange={handleChange('privacyConsent')}
                aria-invalid={errorKeys.privacyConsent ? 'true' : undefined}
              />
              <span>
                {t('auth.privacyConsentPrefix')}{' '}
                <Link to="/privacy">{t('footer.privacyPolicy')}</Link>
              </span>
            </label>
            {errorKeys.privacyConsent && (
              <p className="ui-field__error" role="alert">
                {t(errorKeys.privacyConsent)}
              </p>
            )}
          </div>

          <Button type="submit" variant="primary" size="lg" fullWidth loading={authLoading}>
            {t('auth.registerBtn')}
          </Button>

          <p className="auth-divider-note">
            {t('auth.alreadyRegistered')} <Link to="/login">{t('auth.signInHere')}</Link>
            {' • '}
            <Link to="/verify-email">{t('auth.supabase.haveEmailOtpLink')}</Link>
          </p>
        </form>
      </Card>
    </div>
  );
}
