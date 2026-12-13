import { Contrast, Languages, Minus, Plus, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { useAccessibility } from '../../context/AccessibilityContext';
import { useTranslation } from '../../i18n/useTranslation';
import './AccessibilityToolbar.css';

export function AccessibilityToolbar() {
  const {
    language,
    highContrast,
    textScale,
    reducedMotion,
    isSpeaking,
    toggleLanguage,
    toggleHighContrast,
    setTextScale,
    toggleReducedMotion,
    speakText,
    stopSpeaking,
    announce,
  } = useAccessibility();
  const { t } = useTranslation();

  const handleVoiceReadSummary = () => {
    if (isSpeaking) {
      stopSpeaking();
      announce(t('a11y.stopAudio'));
      return;
    }
    const mainEl = typeof document !== 'undefined' ? document.getElementById('main-content') : null;
    const rawPageText = mainEl?.innerText ? mainEl.innerText.replace(/\s+/g, ' ').trim().slice(0, 420) : '';
    const spoken = rawPageText || t('a11y.voiceSummary');
    speakText(spoken);
    announce(t('a11y.voiceAssist'));
  };

  const handleDecreaseFont = () => {
    const next = textScale === 'xl' ? 'lg' : 'normal';
    setTextScale(next);
    announce(`${t('a11y.standardFont')}: ${next}`);
  };

  const handleIncreaseFont = () => {
    const next = textScale === 'normal' ? 'lg' : 'xl';
    setTextScale(next);
    announce(`${t('a11y.increaseFont')}: ${next}`);
  };

  return (
    <div className="a11y-bar" role="region" aria-label={t('a11y.barLabel')}>
      <div className="container a11y-bar__inner">
        <div className="a11y-bar__helpline">
          <span className="a11y-bar__badge">{t('a11y.helplineBadge')}</span>
          <span>{t('a11y.helplineLine')}</span>
        </div>

        <div className="a11y-bar__controls">
          <button
            type="button"
            className="a11y-chip"
            onClick={() => {
              toggleLanguage();
              announce(language === 'en' ? t('nav.switchToTa') : t('nav.switchToEn'));
            }}
            aria-label={language === 'en' ? t('nav.switchToTa') : t('nav.switchToEn')}
          >
            <Languages size={15} aria-hidden="true" />
            <span>{language === 'en' ? t('common.tamil') : t('common.english')}</span>
          </button>

          <button
            type="button"
            className={`a11y-chip ${highContrast ? 'a11y-chip--active' : ''}`}
            onClick={() => {
              toggleHighContrast();
              announce(t('a11y.highContrast'));
            }}
            aria-pressed={highContrast}
          >
            <Contrast size={15} aria-hidden="true" />
            <span>{t('a11y.highContrast')}</span>
          </button>

          <div className="a11y-scale" role="group" aria-label={t('a11y.fontGroupLabel')}>
            <button
              type="button"
              className="a11y-chip a11y-chip--icon"
              onClick={handleDecreaseFont}
              aria-pressed={textScale === 'normal'}
              aria-label={t('a11y.standardFont')}
              title={t('a11y.standardFont')}
            >
              <Minus size={14} aria-hidden="true" />
              <span>A</span>
            </button>
            <button
              type="button"
              className="a11y-chip a11y-chip--icon"
              onClick={handleIncreaseFont}
              aria-pressed={textScale !== 'normal'}
              aria-label={t('a11y.increaseFont')}
              title={t('a11y.increaseFont')}
            >
              <Plus size={14} aria-hidden="true" />
              <span>A+</span>
            </button>
          </div>

          <button
            type="button"
            className={`a11y-chip ${reducedMotion ? 'a11y-chip--active' : ''}`}
            onClick={() => {
              toggleReducedMotion();
              announce(t('a11y.reduceMotion'));
            }}
            aria-pressed={reducedMotion}
          >
            <Sparkles size={15} aria-hidden="true" />
            <span>{t('a11y.reduceMotion')}</span>
          </button>

          <button
            type="button"
            className={`a11y-chip ${isSpeaking ? 'a11y-chip--active' : ''}`}
            onClick={handleVoiceReadSummary}
            aria-pressed={isSpeaking}
          >
            {isSpeaking ? <VolumeX size={15} aria-hidden="true" /> : <Volume2 size={15} aria-hidden="true" />}
            <span>{isSpeaking ? t('a11y.stopAudio') : t('a11y.voiceAssist')}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
