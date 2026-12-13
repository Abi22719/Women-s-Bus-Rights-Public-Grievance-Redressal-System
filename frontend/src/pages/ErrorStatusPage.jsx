import { useState } from 'react';
import {
  AlertTriangle,
  DatabaseZap,
  FileWarning,
  SearchX,
  ServerCrash,
  ShieldBan,
  WifiOff,
} from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Card, Input } from '../components/ui';
import { useTranslation } from '../i18n/useTranslation';
import './ErrorStatusPage.css';

const VARIANT_CONFIG = {
  'server-unavailable': {
    i18nKey: 'serverUnavailable',
    Icon: ServerCrash,
    showRetry: true,
    primaryAction: 'home',
  },
  'database-unavailable': {
    i18nKey: 'databaseUnavailable',
    Icon: DatabaseZap,
    showRetry: true,
    primaryAction: 'home',
  },
  'invalid-input': {
    i18nKey: 'invalidInput',
    Icon: AlertTriangle,
    showRetry: false,
    primaryAction: 'complaints',
  },
  'upload-failure': {
    i18nKey: 'uploadFailure',
    Icon: FileWarning,
    showRetry: true,
    primaryAction: 'evidence-policy',
  },
  unauthorized: {
    i18nKey: 'unauthorized',
    Icon: ShieldBan,
    showRetry: false,
    primaryAction: 'login',
  },
  'missing-complaint': {
    i18nKey: 'missingComplaint',
    Icon: SearchX,
    showRetry: false,
    primaryAction: 'track-search',
  },
  'network-offline': {
    i18nKey: 'networkOffline',
    Icon: WifiOff,
    showRetry: true,
    primaryAction: 'home',
  },
};

export function ErrorStatusPage({
  variant = null,
  titleOverride = null,
  detailMessage = null,
  onRetry = null,
}) {
  const { kind } = useParams();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [trackingQuery, setTrackingQuery] = useState('');

  const resolvedVariant = VARIANT_CONFIG[variant || kind] ? variant || kind : 'server-unavailable';
  const meta = VARIANT_CONFIG[resolvedVariant];
  const Icon = meta.Icon;

  const code = t(`errorPages.${meta.i18nKey}.code`);
  const title = titleOverride || t(`errorPages.${meta.i18nKey}.title`);
  const body = detailMessage || t(`errorPages.${meta.i18nKey}.body`);

  const handleTrackSubmit = (event) => {
    event.preventDefault();
    const cleaned = trackingQuery.trim().toUpperCase();
    if (cleaned) {
      navigate(`/track?id=${encodeURIComponent(cleaned)}`);
    } else {
      navigate('/track');
    }
  };

  return (
    <section
      className="container error-status-shell"
      aria-labelledby="error-status-heading"
      data-error-variant={resolvedVariant}
    >
      <Card>
        <div className="stack-md">
          <div className="error-status-header">
            <div className="error-status-icon" aria-hidden="true">
              <Icon size={28} />
            </div>
            <div className="stack-xs" style={{ flex: '1 1 260px' }}>
              <span className="error-status-badge">{code}</span>
              <h1 id="error-status-heading" style={{ margin: 0, fontSize: '1.5rem' }}>
                {title}
              </h1>
              <p style={{ margin: 0, color: 'var(--color-text-muted)' }}>{body}</p>
            </div>
          </div>

          {meta.primaryAction === 'track-search' && (
            <form onSubmit={handleTrackSubmit} className="error-track-form">
              <Input
                label={t('errorPages.trackShortcutLabel')}
                placeholder={t('errorPages.trackShortcutPlaceholder')}
                value={trackingQuery}
                onChange={(e) => setTrackingQuery(e.target.value)}
              />
              <Button type="submit" variant="primary">
                {t('errorPages.trackShortcutBtn')}
              </Button>
            </form>
          )}

          <div className="error-status-actions">
            {meta.showRetry && (
              <Button
                type="button"
                variant="primary"
                onClick={() => (onRetry ? onRetry() : window.location.reload())}
              >
                {t('errorPages.retryBtn')}
              </Button>
            )}
            {meta.primaryAction === 'login' && (
              <Link to="/login">
                <Button variant="primary">{t('errorPages.goSignInBtn')}</Button>
              </Link>
            )}
            {meta.primaryAction === 'complaints' && (
              <Link to="/complaints">
                <Button variant="primary">{t('errorPages.goComplaintsBtn')}</Button>
              </Link>
            )}
            {meta.primaryAction === 'evidence-policy' && (
              <Link to="/evidence-policy">
                <Button variant="outline">{t('errorPages.goEvidencePolicyBtn')}</Button>
              </Link>
            )}
            <Link to="/">
              <Button variant={meta.showRetry || meta.primaryAction !== 'home' ? 'outline' : 'primary'}>
                {t('errorPages.goHomeBtn')}
              </Button>
            </Link>
          </div>
        </div>
      </Card>
    </section>
  );
}
