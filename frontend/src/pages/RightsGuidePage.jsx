import { ShieldCheck } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Alert, Card } from '../components/ui';
import { useTranslation } from '../i18n/useTranslation';
import { VoiceAssistButton } from '../features/voice/VoiceAssistButton';

export function RightsGuidePage() {
  const { t, tData } = useTranslation();
  const cards = tData('rights.cards') || [];

  return (
    <div className="container stack-lg">
      <PageHeader
        eyebrow={t('rights.eyebrow')}
        title={t('rights.title')}
        subtitle={t('rights.subtitle')}
      />

      <div className="grid-3">
        {cards.map((item) => (
          <Card
            key={item.title}
            title={item.title}
            headerActions={<ShieldCheck size={20} color="var(--color-primary)" aria-hidden="true" />}
            footer={<VoiceAssistButton text={`${item.title}. ${item.body}`} />}
          >
            <p style={{ margin: 0 }}>{item.body}</p>
          </Card>
        ))}
      </div>

      <Alert variant="info" title={t('rights.helplineTitle')}>
        {t('rights.helplineBody')}
      </Alert>
    </div>
  );
}
