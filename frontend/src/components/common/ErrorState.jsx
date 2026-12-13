import { Link } from 'react-router-dom';
import { useTranslation } from '../../i18n/useTranslation';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';

export function ErrorState({ title, message, onRetry = null, code = null }) {
  const { t } = useTranslation();
  const detailRoute =
    code === 'DATABASE_ERROR'
      ? '/error/database-unavailable'
      : code === 'NETWORK_ERROR'
      ? '/error/network-offline'
      : code === 'FORBIDDEN' || code === 'UNAUTHORIZED'
      ? '/unauthorized'
      : null;

  return (
    <div className="container" style={{ paddingBlock: 'var(--space-6)' }}>
      <Alert variant="danger" title={title || t('errors.genericTitle')}>
        <div className="stack-sm">
          <span>{message || t('errors.genericMessage')}</span>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-2)' }}>
            {onRetry && (
              <Button variant="outline" size="sm" onClick={onRetry}>
                {t('common.tryAgain')}
              </Button>
            )}
            {detailRoute && (
              <Link to={detailRoute}>
                <Button variant="outline" size="sm">
                  {t('common.backHome')}
                </Button>
              </Link>
            )}
          </div>
        </div>
      </Alert>
    </div>
  );
}
