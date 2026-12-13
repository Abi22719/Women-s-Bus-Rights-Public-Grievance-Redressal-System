import { Link } from 'react-router-dom';
import { Button, Card } from '../components/ui';
import { useTranslation } from '../i18n/useTranslation';

export function NotFoundPage() {
  const { t } = useTranslation();

  return (
    <div className="container" style={{ maxWidth: '640px', paddingBlock: 'var(--space-10)' }}>
      <Card title={t('notFound.title')} subtitle={t('notFound.subtitle')}>
        <div className="stack-md">
          <p style={{ margin: 0 }}>{t('notFound.body')}</p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 'var(--space-3)' }}>
            <Link to="/">
              <Button variant="primary">{t('common.backHome')}</Button>
            </Link>
            <Link to="/track">
              <Button variant="outline">{t('errorPages.trackShortcutBtn')}</Button>
            </Link>
            <Link to="/complaints">
              <Button variant="outline">{t('errorPages.goComplaintsBtn')}</Button>
            </Link>
          </div>
        </div>
      </Card>
    </div>
  );
}
