import { PageHeader } from '../components/common/PageHeader';
import { Alert, Card } from '../components/ui';
import { useTranslation } from '../i18n/useTranslation';

export function TermsPage() {
  const { t, tData } = useTranslation();
  const sections = tData('trust.termsSections') || [];

  return (
    <div className="container stack-lg" style={{ maxWidth: '880px' }}>
      <PageHeader
        eyebrow={t('trust.eyebrow')}
        title={t('trust.termsTitle')}
        subtitle={t('trust.termsSubtitle')}
      />

      <Alert variant="warning" title={t('trust.termsAlertTitle')}>
        {t('trust.termsAlertBody')}
      </Alert>

      {sections.map((section) => (
        <Card key={section.title} title={section.title}>
          <p style={{ margin: 0 }}>{section.body}</p>
        </Card>
      ))}
    </div>
  );
}
