import { useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { useAccessibility } from '../../context/AccessibilityContext';
import { useTranslation } from '../../i18n/useTranslation';
import { speakVoicePrompt, stopVoicePrompt } from '../../services/voiceEngine';
import { Button } from '../../components/ui/Button';

export function VoiceAssistButton({ text, label, stopLabel, serverTtsConfigured = false }) {
  const { language, isSpeaking, speakText, stopSpeaking } = useAccessibility();
  const { t } = useTranslation();
  const [sarvamSpeaking, setSarvamSpeaking] = useState(false);

  const active = isSpeaking || sarvamSpeaking;

  const handleToggle = () => {
    if (active) {
      stopVoicePrompt();
      stopSpeaking();
      setSarvamSpeaking(false);
      return;
    }
    if (serverTtsConfigured) {
      const locale = language === 'ta' ? 'ta-IN' : 'en-IN';
      speakVoicePrompt(text, locale, {
        serverTtsConfigured: true,
        onStart: () => setSarvamSpeaking(true),
        onEnd: () => setSarvamSpeaking(false),
        onUnavailable: () => setSarvamSpeaking(false),
      });
      return;
    }
    speakText(text);
  };

  return (
    <Button
      variant="outline"
      size="sm"
      leftIcon={active ? <VolumeX size={16} /> : <Volume2 size={16} />}
      onClick={handleToggle}
      aria-pressed={active}
    >
      {active ? stopLabel || t('a11y.stop') : label || t('a11y.listen')}
    </Button>
  );
}
