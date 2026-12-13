import { PageHeader } from '../components/common/PageHeader';
import { Card } from '../components/ui';
import { useTranslation } from '../i18n/useTranslation';

export function EvidenceHandlingPage() {
  const { t, tData } = useTranslation();
  const sections = tData('trust.evidenceSections') || [];

  return (
    <div className="container stack-lg" style={{ maxWidth: '880px' }}>
      <PageHeader
        eyebrow={t('trust.eyebrow')}
        title={t('trust.evidenceTitle')}
        subtitle={t('trust.evidenceSubtitle')}
      />

      {sections.map((section) => (
        <Card key={section.title} title={section.title}>
          <p style={{ margin: 0 }}>{section.body}</p>
        </Card>
      ))}
    </div>
  );
}
