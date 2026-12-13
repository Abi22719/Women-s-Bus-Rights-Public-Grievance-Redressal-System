import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Languages, Mic, MicOff, Sparkles, Square } from 'lucide-react';
import { PageHeader } from '../../components/common/PageHeader';
import { Alert, Button, Card, Input, StatusBadge } from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { useVoiceAssistant } from '../../context/VoiceAssistantContext';
import { VOICE_WELCOME_MESSAGES } from '../../data/voiceQuestions';
import { VoiceAssistButton } from '../../features/voice/VoiceAssistButton';
import { translateApiError } from '../../i18n/errorTranslator';
import { useTranslation } from '../../i18n/useTranslation';
import { aiService } from '../../services/aiService';
import { isMediaRecorderSupported, startControlledAudioRecording } from '../../services/voiceEngine';
import { voiceService } from '../../services/voiceService';

export function PassengerVoicePage() {
  const { language, t } = useTranslation();
  const { showToast } = useToast();
  const { openAssistant, setVoiceDraft } = useVoiceAssistant();
  const navigate = useNavigate();

  const [transcript, setTranscript] = useState('');
  const [translatedTranscript, setTranslatedTranscript] = useState('');
  const [listening, setListening] = useState(false);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [transcribingAudio, setTranscribingAudio] = useState(false);
  const [triage, setTriage] = useState(null);
  const [processing, setProcessing] = useState(false);
  const [serverTtsConfigured, setServerTtsConfigured] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const sarvamRecorderRef = useRef(null);
  const recognitionRef = useRef(null);

  useEffect(() => {
    let active = true;
    voiceService
      .getConfig()
      .then((res) => {
        if (active) setServerTtsConfigured(Boolean(res?.data?.provider?.server_tts_configured));
      })
      .catch(() => {});
    return () => {
      active = false;
      sarvamRecorderRef.current?.cancelRecording();
      recognitionRef.current?.abort?.();
    };
  }, []);

  const SpeechRecognitionImpl =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : null;

  const handleToggleDictation = () => {
    setVoiceError('');
    if (!SpeechRecognitionImpl) {
      showToast({
        variant: 'info',
        title: t('passenger.voice.unsupportedTitle'),
        message: t('passenger.voice.unsupportedBody'),
      });
      return;
    }

    if (listening) {
      recognitionRef.current?.stop?.();
      setListening(false);
      return;
    }

    const recognition = new SpeechRecognitionImpl();
    recognition.lang = language === 'ta' ? 'ta-IN' : 'en-IN';
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const spoken = event.results?.[0]?.[0]?.transcript || '';
      setTranscript((prev) => (prev ? `${prev} ${spoken}` : spoken));
      setListening(false);
    };
    recognition.onerror = (event) => {
      if (event?.error === 'not-allowed') {
        setVoiceError(t('voiceAssistant.errors.mic_denied'));
      }
      setListening(false);
    };
    recognition.onend = () => setListening(false);
    recognitionRef.current = recognition;
    setListening(true);
    recognition.start();
  };

  const handleToggleSarvamAudio = async () => {
    setVoiceError('');
    if (recordingAudio) {
      const clip = await sarvamRecorderRef.current?.stopRecording();
      sarvamRecorderRef.current = null;
      setRecordingAudio(false);
      if (!clip?.blob) return;

      const activeLocale = language === 'ta' ? 'ta-IN' : 'en-IN';
      setTranscribingAudio(true);
      try {
        const res = await voiceService.transcribeAudio(
          clip.blob,
          clip.fileName || 'voice-complaint.webm',
          activeLocale,
          true,
          activeLocale === 'ta-IN'
        );
        const d = res?.data || {};
        if (d.transcribed && (d.original_transcript || d.text)) {
          const orig = d.original_transcript || d.text;
          setTranscript((prev) => (prev ? `${prev} ${orig}` : orig));
          if (d.translated_transcript) {
            setTranslatedTranscript(d.translated_transcript);
          }
        } else if (d.fallback_required) {
          const fallbackMsg = d.message || t('voiceAssistant.sarvamFallbackNotice');
          setVoiceError(fallbackMsg);
          showToast({
            variant: 'info',
            title: t('passenger.voice.title'),
            message: fallbackMsg,
          });
          if (SpeechRecognitionImpl) handleToggleDictation();
        }
      } catch (err) {
        const errMsg = translateApiError(err, t);
        setVoiceError(errMsg);
        showToast({
          variant: 'warning',
          title: t('passenger.voice.title'),
          message: errMsg,
        });
        if (SpeechRecognitionImpl) handleToggleDictation();
      } finally {
        setTranscribingAudio(false);
      }
      return;
    }

    const rec = await startControlledAudioRecording({
      onError: () => {
        showToast({
          variant: 'warning',
          title: t('passenger.voice.title'),
          message: t('voiceAssistant.errors.mic_denied'),
        });
      },
    });
    if (rec) {
      sarvamRecorderRef.current = rec;
      setRecordingAudio(true);
    }
  };

  const handleAnalyze = async (withTranslate = false) => {
    if (transcript.trim().length < 5) {
      showToast({
        variant: 'warning',
        title: t('passenger.voice.title'),
        message: t('complaints.validation.aiMinLength'),
      });
      return;
    }
    setProcessing(true);
    try {
      const normalizedRes = await voiceService.normalizeTranscript(
        transcript,
        language === 'ta' ? 'ta-IN' : 'en-IN',
        Boolean(withTranslate),
        false
      );
      const cleanText = normalizedRes.data?.normalized_text || transcript.trim();
      setTranscript(cleanText);
      if (normalizedRes.data?.translated_transcript) {
        setTranslatedTranscript(normalizedRes.data.translated_transcript);
      } else if (withTranslate && normalizedRes.data?.translation_fallback) {
        showToast({
          variant: 'info',
          title: t('passenger.voice.title'),
          message: normalizedRes.data.translation_message || t('voiceAssistant.sarvamFallbackNotice'),
        });
      }
      const aiRes = await aiService.previewTriage(normalizedRes.data?.translated_transcript || cleanText);
      setTriage(aiRes.data);
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('complaints.toastAiErrTitle'),
        message: translateApiError(err, t),
      });
    } finally {
      setProcessing(false);
    }
  };

  const handleProceedToForm = () => {
    const cleanOrig = transcript.trim();
    const cleanTr = translatedTranscript.trim();
    setVoiceDraft((prev) => ({
      ...prev,
      description: cleanOrig,
      original_transcript: cleanOrig,
      translated_transcript: cleanTr,
      transcript_language_code: language === 'ta' ? 'ta-IN' : 'en-IN',
    }));
    const params = new URLSearchParams();
    if (cleanOrig) {
      params.set('description', cleanOrig);
      params.set('original_transcript', cleanOrig);
    }
    if (cleanTr) params.set('translated_transcript', cleanTr);
    params.set('transcript_language_code', language === 'ta' ? 'ta-IN' : 'en-IN');
    if (triage?.suggested_category) params.set('category', triage.suggested_category);
    navigate(`/dashboard/register?${params.toString()}`);
  };

  return (
    <div className="stack-lg">
      <PageHeader
        eyebrow={t('passenger.nav.voice')}
        title={t('passenger.voice.title')}
        subtitle={t('passenger.voice.subtitle')}
      />

      <Alert variant="info" title={t('voiceAssistant.panelTitle')}>
        <div className="stack-sm">
          <p style={{ margin: 0 }}>{language === 'ta' ? VOICE_WELCOME_MESSAGES.ta : VOICE_WELCOME_MESSAGES.en}</p>
          <div className="cluster">
            <Button type="button" size="sm" variant="primary" leftIcon={<Mic size={15} />} onClick={openAssistant}>
              {t('voiceAssistant.fabLabel')}
            </Button>
            <VoiceAssistButton
              text={language === 'ta' ? VOICE_WELCOME_MESSAGES.ta : VOICE_WELCOME_MESSAGES.en}
              label={t('voiceAssistant.readWelcomeBtn')}
              serverTtsConfigured={serverTtsConfigured}
            />
          </div>
        </div>
      </Alert>

      <div className="grid-2">
        <Card title={t('passenger.voice.recorderTitle')} subtitle={t('passenger.voice.recorderSubtitle')}>
          <div className="stack-md">
            <div className="cluster">
              <Button
                type="button"
                variant={recordingAudio || listening ? 'danger' : 'primary'}
                leftIcon={recordingAudio || listening ? <Square size={16} /> : <Mic size={18} />}
                onClick={isMediaRecorderSupported() ? handleToggleSarvamAudio : handleToggleDictation}
                loading={transcribingAudio}
              >
                {recordingAudio
                  ? t('voiceAssistant.stopSarvamBtn')
                  : listening
                  ? t('passenger.voice.stopBtn')
                  : t('passenger.voice.startBtn')}
              </Button>
              <Button
                type="button"
                variant="secondary"
                leftIcon={<Sparkles size={16} />}
                onClick={() => handleAnalyze(false)}
                loading={processing}
              >
                {t('passenger.voice.analyzeBtn')}
              </Button>
              <Button
                type="button"
                variant="outline"
                leftIcon={<Languages size={16} />}
                onClick={() => handleAnalyze(true)}
                loading={processing}
              >
                {t('voiceAssistant.translateEnBtn')}
              </Button>
            </div>

            {voiceError && <Alert variant="warning">{voiceError}</Alert>}

            <Input
              label={`${t('passenger.voice.transcriptLabel')} — ${t('voiceAssistant.originalTranscriptLabel')}`}
              multiline
              rows={4}
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder={t('passenger.voice.transcriptPlaceholder')}
            />

            {translatedTranscript && (
              <Input
                label={t('voiceAssistant.translatedTranscriptLabel')}
                multiline
                rows={3}
                value={translatedTranscript}
                onChange={(e) => setTranslatedTranscript(e.target.value)}
              />
            )}

            <Button type="button" variant="accent" onClick={handleProceedToForm}>
              {t('passenger.voice.continueBtn')}
            </Button>
          </div>
        </Card>

        <div className="stack-md">
          <Card title={t('complaints.aiCardTitle')} variant="soft">
            {triage ? (
              <div className="stack-sm">
                <div className="cluster">
                  <span>{t('complaints.suggestedPriority')}</span>
                  <StatusBadge status={triage.suggested_priority} />
                </div>
                <p style={{ margin: 0 }}>
                  {t('complaints.suggestedCategory')}{' '}
                  <strong>{t(`categories.${triage.suggested_category}.title`)}</strong>
                </p>
              </div>
            ) : (
              <p style={{ margin: 0 }}>{t('complaints.aiPromptText')}</p>
            )}
          </Card>

          <Alert variant="info" title={t('passenger.voice.tipTitle')}>
            {t('passenger.voice.tipBody')}
          </Alert>
        </div>
      </div>
    </div>
  );
}
