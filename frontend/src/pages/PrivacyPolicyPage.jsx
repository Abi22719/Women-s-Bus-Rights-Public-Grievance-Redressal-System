import { PageHeader } from '../components/common/PageHeader';
import { Alert, Card } from '../components/ui';
import { useTranslation } from '../i18n/useTranslation';

export function PrivacyPolicyPage() {
  const { t, tData } = useTranslation();
  const sections = tData('trust.privacySections') || [];

  return (
    <div className="container stack-lg" style={{ maxWidth: '880px' }}>
      <PageHeader
        eyebrow={t('trust.eyebrow')}
        title={t('trust.privacyTitle')}
        subtitle={t('trust.privacySubtitle')}
      />

      <Alert variant="info" title={t('trust.privacyAlertTitle')}>
        {t('trust.privacyAlertBody')}
      </Alert>

      {sections.map((section) => (
        <Card key={section.title} title={section.title}>
          <p style={{ margin: 0 }}>{section.body}</p>
        </Card>
      ))}
    </div>
  );
}
