import { ExternalLink, Mail, Mic, PhoneCall } from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { Alert, Button, Card } from '../../components/ui';
import { useVoiceAssistant } from '../../context/VoiceAssistantContext';
import { VoiceAssistButton } from '../../features/voice/VoiceAssistButton';
import { useTranslation } from '../../i18n/useTranslation';

export function PassengerHelpPage() {
  const { t } = useTranslation();
  const { openAssistant } = useVoiceAssistant();

  return (
    <div className="stack-lg">
      <PageHeader
        eyebrow={t('passenger.nav.help')}
        title={t('passenger.help.title')}
        subtitle={t('passenger.help.subtitle')}
      />

      <div className="grid-2">
        <Card title={t('home.helpCentreCardTitle')} subtitle={t('home.helpCentreCardSubtitle')}>
          <div className="stack-md">
            <div className="cluster">
              <Mail size={18} color="var(--color-primary)" aria-hidden="true" />
              <span>{t('home.helpEmail')}</span>
            </div>
            <div className="cluster">
              <PhoneCall size={18} color="var(--color-primary)" aria-hidden="true" />
              <span>{t('home.helpHelplines')}</span>
            </div>
            <div className="cluster">
              <VoiceAssistButton
                text={`${t('home.helpCentreCardTitle')}. ${t('home.helpHelplines')}`}
                label={t('voiceAssistant.readAloudBtn')}
              />
              <Button type="button" size="sm" variant="primary" leftIcon={<Mic size={15} />} onClick={openAssistant}>
                {t('voiceAssistant.fabLabel')}
              </Button>
            </div>
            <div className="stack-sm">
              <strong>{t('home.officialChannelsTitle')}</strong>
              <a href="https://www.tnstc.in/" target="_blank" rel="noopener noreferrer">
                {t('home.tnstcLink')} <ExternalLink size={13} style={{ display: 'inline' }} aria-hidden="true" />
              </a>
              <a href="https://cmhelpline.tnega.org/" target="_blank" rel="noopener noreferrer">
                {t('home.cmHelplineLink')} <ExternalLink size={13} style={{ display: 'inline' }} aria-hidden="true" />
              </a>
            </div>
          </div>
        </Card>

        <Card title={t('rights.helplineTitle')}>
          <div className="stack-md">
            <Alert variant="warning" title={t('complaints.emergencyTitle')}>
              {t('complaints.emergencyBody')}
            </Alert>
            <p style={{ margin: 0 }}>{t('home.aboutAlertBody')}</p>
          </div>
        </Card>
      </div>
    </div>
  );
}
