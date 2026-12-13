import { useState } from 'react';
import { Link } from 'react-router-dom';
import { KeyRound } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Alert, Button, Card, Input } from '../components/ui';
import { translateApiError } from '../i18n/errorTranslator';
import { useTranslation } from '../i18n/useTranslation';
import { authService } from '../services/authService';
import './AuthPages.css';

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [identifier, setIdentifier] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState(null);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (!identifier.trim()) {
      setErrorMsg(t('auth.validation.identifierRequired'));
      return;
    }

    setLoading(true);
    setErrorMsg('');
    try {
      const res = await authService.forgotPassword(identifier.trim());
      setResult(res.data || { accepted: true });
    } catch (err) {
      setErrorMsg(translateApiError(err, t));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="container auth-page-shell stack-lg">
      <PageHeader
        eyebrow={t('auth.resetEyebrow')}
        title={t('auth.forgotTitle')}
        subtitle={t('auth.forgotSubtitle')}
      />

      <Card
        title={t('auth.forgotCardTitle')}
        headerActions={<KeyRound size={20} color="var(--color-primary)" aria-hidden="true" />}
        className="auth-card-premium"
      >
        <form onSubmit={handleSubmit} className="stack-md" noValidate>
          {errorMsg && (
            <Alert variant="danger" title={t('auth.resetErrTitle')}>
              {errorMsg}
            </Alert>
          )}

          {result && (
            <Alert variant="success" title={t('auth.forgotSentTitle')}>
              <div className="stack-sm">
                <span>{t('auth.forgotSentBody')}</span>
                {result.dev_reset_token && (
                  <Link to={`/reset-password?token=${encodeURIComponent(result.dev_reset_token)}`}>
                    {t('auth.devProceedResetLink')}
                  </Link>
                )}
              </div>
            </Alert>
          )}

          <Input
            label={t('auth.identifierLabel')}
            value={identifier}
            onChange={(e) => {
              setIdentifier(e.target.value);
              setErrorMsg('');
            }}
            placeholder={t('auth.identifierPlaceholder')}
            required
          />

          <Button type="submit" variant="primary" size="lg" fullWidth loading={loading}>
            {t('auth.forgotSubmitBtn')}
          </Button>

          <p className="auth-divider-note">
            <Link to="/reset-password">{t('auth.haveResetTokenLink')}</Link> &bull;{' '}
            <Link to="/login">{t('auth.backToLogin')}</Link>
          </p>
        </form>
      </Card>
    </div>
  );
}
