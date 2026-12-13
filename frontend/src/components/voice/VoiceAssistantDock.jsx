import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Square,
  Trash2,
  Volume2,
  X,
  Edit3,
  Send,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Alert, Button, Dropdown, Input } from '../ui';
import { useAccessibility } from '../../context/AccessibilityContext';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useVoiceAssistant } from '../../context/VoiceAssistantContext';
import { COMPLAINT_CATEGORY_IDS } from '../../data/homepageContent';
import { translateApiError } from '../../i18n/errorTranslator';
import { LAST_SUBMITTED_COMPLAINT_KEY } from '../../pages/ComplaintSuccessPage';
import { complaintService } from '../../services/complaintService';
import {
  VOICE_QUESTIONS,
  VOICE_WELCOME_MESSAGES,
  detectSpokenLocale,
  extractFieldsFromVoiceAnswer,
  inferCategoryFromVoiceText,
  matchVoiceNavCommand,
} from '../../data/voiceQuestions';
import { useTranslation } from '../../i18n/useTranslation';
import {
  createSpeechRecognitionSession,
  isMediaRecorderSupported,
  isSpeechRecognitionSupported,
  speakVoicePrompt,
  startControlledAudioRecording,
  stopVoicePrompt,
} from '../../services/voiceEngine';
import { voiceService } from '../../services/voiceService';
import './VoiceAssistantDock.css';

function generateVoiceIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `wbr-va-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function inferVoiceComplaintCategory(text = '') {
  const normalized = String(text || '').toLowerCase();
  if (/refus|deny|denied|pass|free bus|zero ticket|இலவச|மறு|ஏற விட|டிக்கெட்/.test(normalized)) {
    return 'refused_travel';
  }
  if (/didn.?t stop|did not stop|failed to stop|speed|skip|நிற்காமல்|நிறுத்தாமல்|நிற்கவில்லை/.test(normalized)) {
    return 'driver_failed_to_stop';
  }
  if (/passed without|overtook|bypassed|தாண்டி/.test(normalized)) {
    return 'bus_passed_without_stopping';
  }
  if (/stop|shelter|lighting|bench|dark|நிறுத்தம்|விளக்கு|இருட்டு/.test(normalized)) {
    return 'bus_stop_negligence';
  }
  return 'other_bus_issue';
}

export function VoiceAssistantDock() {
  const { isOpen, setIsOpen, voiceDraft, setVoiceDraft, pendingAudioEvidence, setPendingAudioEvidence, clearAudioEvidence } =
    useVoiceAssistant();
  const { language, setLanguage, announce } = useAccessibility();
  const { isAuthenticated } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();
  const [voiceModeLang, setVoiceModeLang] = useState(language === 'ta' ? 'ta-IN' : 'en-IN');
  const [micConsent, setMicConsent] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [showSummary, setShowSummary] = useState(false);
  const [summaryCategory, setSummaryCategory] = useState('');
  const [summaryDate, setSummaryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [summaryTime, setSummaryTime] = useState(() => new Date().toTimeString().slice(0, 5));
  const [summaryAnonymous, setSummaryAnonymous] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => generateVoiceIdempotencyKey());
  const [submittingComplaint, setSubmittingComplaint] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const vaSubmitLockRef = useRef(false);
  const [currentInput, setCurrentInput] = useState('');
  const [listenState, setListenState] = useState('idle'); // idle | listening | paused
  const [errorCode, setErrorCode] = useState('');
  const [ttsVisibleFallback, setTtsVisibleFallback] = useState('');
  const [clipRecording, setClipRecording] = useState(false);
  const [sarvamRecording, setSarvamRecording] = useState(false);
  const [sarvamProcessing, setSarvamProcessing] = useState(false);
  const [providerNotice, setProviderNotice] = useState('');
  const [voiceCaps, setVoiceCaps] = useState({ serverSttConfigured: false, serverTtsConfigured: false });

  const sessionRef = useRef(null);
  const recorderRef = useRef(null);
  const sarvamRecorderRef = useRef(null);
  const resumeAppendRef = useRef(false);
  const suppressNextAutoSpeakRef = useRef(false);

  useEffect(() => {
    setVoiceModeLang((prev) => (prev === 'auto' ? 'auto' : language === 'ta' ? 'ta-IN' : 'en-IN'));
  }, [language]);

  useEffect(() => {
    let active = true;
    voiceService
      .getConfig()
      .then((res) => {
        if (!active) return;
        const cap = res?.data?.provider || {};
        setVoiceCaps({
          serverSttConfigured: Boolean(cap.server_stt_configured),
          serverTtsConfigured: Boolean(cap.server_tts_configured),
        });
      })
      .catch(() => {
        // Keep browser fallback defaults offline
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      sessionRef.current?.abort();
      recorderRef.current?.cancelRecording();
      sarvamRecorderRef.current?.cancelRecording();
      stopVoicePrompt();
    };
  }, []);

  const currentQuestion = VOICE_QUESTIONS[stepIdx] || VOICE_QUESTIONS[0];
  const isTamilLocale = voiceModeLang === 'ta-IN' || (voiceModeLang === 'auto' && language === 'ta');
  const welcomeText = isTamilLocale ? VOICE_WELCOME_MESSAGES.ta : VOICE_WELCOME_MESSAGES.en;
  const questionPromptText = isTamilLocale ? currentQuestion.ta : currentQuestion.en;
  const questionHintText = isTamilLocale ? currentQuestion.hintTa : currentQuestion.hintEn;

  const speakOrShowFallback = (text, localeOverride = null) => {
    const loc = localeOverride || (isTamilLocale ? 'ta-IN' : 'en-IN');
    setTtsVisibleFallback(text);
    announce(text, 'polite');
    speakVoicePrompt(text, loc, {
      serverTtsConfigured: voiceCaps.serverTtsConfigured,
      onUnavailable: () => setTtsVisibleFallback(text),
    });
  };

  // Speak active question automatically when advancing or opening the assistant
  useEffect(() => {
    if (!isOpen || showSummary) return;
    if (suppressNextAutoSpeakRef.current) {
      suppressNextAutoSpeakRef.current = false;
      return;
    }
    const loc = isTamilLocale ? 'ta-IN' : 'en-IN';
    setTtsVisibleFallback(questionPromptText);
    speakVoicePrompt(questionPromptText, loc, {
      serverTtsConfigured: voiceCaps.serverTtsConfigured,
      onUnavailable: () => setTtsVisibleFallback(questionPromptText),
    });
  }, [isOpen, showSummary, stepIdx, isTamilLocale, questionPromptText, voiceCaps.serverTtsConfigured]);

  /** Extract structured fields from a recognized answer and sync immediately into voiceDraft/form. */
  const syncRecognizedTextToDraft = (qKey, spokenText, extraMeta = null) => {
    const clean = String(spokenText || '').trim();
    if (!clean) return;
    const extracted = extractFieldsFromVoiceAnswer(qKey, clean);
    setVoiceDraft((prev) => {
      const next = { ...prev, ...extracted, ...(extraMeta || {}) };
      if (qKey === 'description' && clean) {
        next.category = next.category || inferVoiceComplaintCategory(clean);
        next.original_transcript = next.original_transcript || clean;
        next.transcript_language_code = voiceModeLang === 'auto' ? (language === 'ta' ? 'ta-IN' : 'en-IN') : voiceModeLang;
      }
      return next;
    });
  };

  const applyNavigationCommand = (cmd) => {
    if (cmd === 'open_complaint_form') {
      navigate(isAuthenticated ? '/dashboard/register' : '/complaints');
      return true;
    }
    if (cmd === 'open_dashboard') {
      navigate(isAuthenticated ? '/dashboard' : '/login');
      return true;
    }
    if (cmd === 'track_complaint') {
      navigate(isAuthenticated ? '/dashboard/track' : '/track');
      return true;
    }
    if (cmd === 'go_back') {
      navigate(-1);
      return true;
    }
    if (cmd === 'read_summary') {
      setShowSummary(true);
      handleReadSummary();
      return true;
    }
    if (cmd === 'change_language') {
      const nextUi = language === 'ta' ? 'en' : 'ta';
      setLanguage(nextUi);
      setVoiceModeLang(nextUi === 'ta' ? 'ta-IN' : 'en-IN');
      return true;
    }
    if (cmd === 'open_login') {
      navigate('/login');
      return true;
    }
    if (cmd === 'open_register') {
      navigate('/register');
      return true;
    }
    if (cmd === 'open_forgot_password') {
      navigate('/forgot-password');
      return true;
    }
    return false;
  };

  const handleLanguageSelect = (val) => {
    setVoiceModeLang(val);
    if (val === 'ta-IN') setLanguage('ta');
    if (val === 'en-IN') setLanguage('en');
    // Existing captured answers in voiceDraft are preserved intentionally
  };

  const startBrowserSpeechSession = () => {
    if (!isSpeechRecognitionSupported()) {
      setErrorCode('unsupported_browser');
      return false;
    }

    const activeLocale = voiceModeLang === 'auto' ? (language === 'ta' ? 'ta-IN' : 'en-IN') : voiceModeLang;
    resumeAppendRef.current = listenState === 'paused';
    sessionRef.current?.abort();
    const session = createSpeechRecognitionSession({
      locale: activeLocale,
      onResult: ({ finalText, interimText }) => {
        const merged = finalText || interimText;
        if (merged) {
          setCurrentInput((prev) => (resumeAppendRef.current && prev ? `${prev} ${merged}` : merged));
        }
        if (finalText) {
          resumeAppendRef.current = false;
          syncRecognizedTextToDraft(currentQuestion.key, finalText);
          const nav = matchVoiceNavCommand(finalText);
          if (nav) {
            applyNavigationCommand(nav);
          }
          setListenState('idle');
        }
      },
      onError: (code) => {
        if (code !== 'aborted') setErrorCode(code);
        setListenState('idle');
      },
      onEnd: () => {
        setListenState((prev) => (prev === 'paused' ? 'paused' : 'idle'));
      },
    });
    sessionRef.current = session;
    setListenState('listening');
    session.start();
    return true;
  };

  const handleStartListening = () => {
    setErrorCode('');
    setProviderNotice('');
    if (!micConsent) {
      setErrorCode('consent_required');
      announce(t('voiceAssistant.errors.consent_required'), 'assertive');
      return;
    }

    // Prefer Sarvam Saaras v4 via MediaRecorder when configured on server; preserve Web Speech fallback.
    if (voiceCaps.serverSttConfigured && isMediaRecorderSupported()) {
      if (!sarvamRecording) {
        handleToggleSarvamRecording();
      }
      return;
    }

    startBrowserSpeechSession();
  };

  const handlePauseListening = () => {
    sessionRef.current?.stop();
    setListenState('paused');
  };

  const handleStopListening = () => {
    if (sarvamRecording) {
      handleToggleSarvamRecording();
      return;
    }
    sessionRef.current?.stop();
    setListenState('idle');
  };

  const handleCancelClear = () => {
    sessionRef.current?.abort();
    sarvamRecorderRef.current?.cancelRecording();
    sarvamRecorderRef.current = null;
    setSarvamRecording(false);
    setListenState('idle');
    setCurrentInput('');
    setErrorCode('');
    setProviderNotice('');
    stopVoicePrompt();
  };

  const commitCurrentStepAndAdvance = (forceSkip = false) => {
    setErrorCode('');
    const qKey = currentQuestion.key;
    const text = forceSkip ? 'skip' : currentInput.trim();

    if (!text && !currentQuestion.optional) {
      setErrorCode('required_step');
      speakOrShowFallback(t('voiceAssistant.errors.required_step'));
      return;
    }

    const extracted = extractFieldsFromVoiceAnswer(qKey, text || (currentQuestion.optional ? 'skip' : ''));
    if (voiceModeLang === 'auto' && text) {
      detectSpokenLocale(text);
    }

    const applyUpdate = (fieldsObj) => {
      setVoiceDraft((prev) => {
        const next = { ...prev, ...fieldsObj };
        if (qKey === 'description' && text) {
          next.category = next.category || inferCategoryFromVoiceText(text);
          next.original_transcript = next.original_transcript || text;
          next.transcript_language_code = voiceModeLang === 'auto' ? 'ta-IN' : voiceModeLang;
        }
        return next;
      });
    };

    // Apply local extraction synchronously for instant UI progression
    applyUpdate(extracted);

    if (text && !forceSkip) {
      voiceService
        .parseResponse(qKey, text, voiceModeLang === 'auto' ? 'ta-IN' : voiceModeLang)
        .then((res) => {
          if (res?.data?.extracted_fields) {
            applyUpdate(res.data.extracted_fields);
          }
        })
        .catch(() => {
          // Offline / non-API environment falls back cleanly to local parser
        });
    }

    if (stepIdx + 1 < VOICE_QUESTIONS.length) {
      const nextStep = stepIdx + 1;
      const nextQuestion = VOICE_QUESTIONS[nextStep];
      const nextPrompt = isTamilLocale ? nextQuestion.ta : nextQuestion.en;
      if (!forceSkip && text) {
        const spokenConfirm = isTamilLocale
          ? `${text} பதிவு செய்யப்பட்டது. ${nextPrompt}`
          : `Confirmed: ${text}. ${nextPrompt}`;
        suppressNextAutoSpeakRef.current = true;
        speakOrShowFallback(spokenConfirm);
      }
      setStepIdx(nextStep);
      const nextKey = nextQuestion.key;
      setCurrentInput(nextKey === 'incident_datetime' ? '' : String(voiceDraft[nextKey] || ''));
    } else {
      setShowSummary(true);
      const summarySpeech = isTamilLocale
        ? `புகார் சுருக்கம்: பெயர் ${voiceDraft.reporter_name || 'அடையாளம் மறைப்பு'}, மாவட்டம் ${voiceDraft.district || '-'}, வழித்தடம் ${voiceDraft.route_number || '-'}, நிறுத்தம் ${voiceDraft.boarding_stop || '-'}, விவரம் ${voiceDraft.description || '-'}.`
        : `Complaint summary: Name ${voiceDraft.reporter_name || 'Anonymous'}, District ${voiceDraft.district || 'Not set'}, Route ${voiceDraft.route_number || 'Not set'}, Bus Stop ${voiceDraft.boarding_stop || 'Not set'}, Incident ${voiceDraft.description || 'Not provided'}.`;
      speakOrShowFallback(summarySpeech);
    }
  };

  const handleRepeatStep = () => {
    setCurrentInput('');
    speakOrShowFallback(questionPromptText);
  };

  const handleStartAudioClip = async () => {
    if (!micConsent) {
      setErrorCode('consent_required');
      return;
    }
    setErrorCode('');
    const rec = await startControlledAudioRecording({
      onError: (code) => {
        setErrorCode(code);
        setClipRecording(false);
      },
    });
    if (rec) {
      recorderRef.current = rec;
      setClipRecording(true);
    }
  };

  const handleStopAudioClip = async () => {
    const clip = await recorderRef.current?.stopRecording();
    recorderRef.current = null;
    setClipRecording(false);
    if (clip) {
      setPendingAudioEvidence(clip);
    }
  };

  const handleToggleSarvamRecording = async () => {
    setErrorCode('');
    setProviderNotice('');
    if (!micConsent) {
      setErrorCode('consent_required');
      announce(t('voiceAssistant.errors.consent_required'), 'assertive');
      return;
    }

    if (sarvamRecording) {
      const recorded = await sarvamRecorderRef.current?.stopRecording();
      sarvamRecorderRef.current = null;
      setSarvamRecording(false);
      if (recorded?.errorCode || !recorded?.blob || recorded.blob.size === 0) {
        setProviderNotice(
          recorded?.errorCode === 'mic_silent'
            ? 'No audio signal captured from your microphone. Please check if your mic is muted and speak again.'
            : 'Recorded audio clip was empty. Please speak clearly before stopping.'
        );
        return;
      }

      const activeLocale = voiceModeLang === 'auto' ? (language === 'ta' ? 'ta-IN' : 'en-IN') : voiceModeLang;
      setSarvamProcessing(true);
      try {
        const res = await voiceService.transcribeAudio(
          recorded.blob,
          recorded.fileName || 'voice-query.wav',
          activeLocale,
          true,
          activeLocale.startsWith('ta')
        );
        const d = res?.data || {};
        if (d.transcribed && (d.original_transcript || d.text)) {
          const origText = d.original_transcript || d.text;
          setCurrentInput((prev) => (prev ? `${prev} ${origText}` : origText));
          syncRecognizedTextToDraft(currentQuestion.key, origText, {
            original_transcript: voiceDraft.original_transcript ? `${voiceDraft.original_transcript} ${origText}` : origText,
            translated_transcript: d.translated_transcript || voiceDraft.translated_transcript,
            transcript_language_code: d.language_code || activeLocale,
          });
        } else if (d.fallback_required) {
          setProviderNotice(d.message || t('voiceAssistant.sarvamFallbackNotice'));
          if (isSpeechRecognitionSupported()) {
            startBrowserSpeechSession();
          }
        }
      } catch {
        setProviderNotice(t('voiceAssistant.sarvamFallbackNotice'));
        if (isSpeechRecognitionSupported()) {
          startBrowserSpeechSession();
        }
      } finally {
        setSarvamProcessing(false);
      }
      return;
    }

    const rec = await startControlledAudioRecording({
      onError: (code) => {
        setErrorCode(code);
        setSarvamRecording(false);
      },
    });
    if (rec) {
      sarvamRecorderRef.current = rec;
      setSarvamRecording(true);
    }
  };

  const handleTranslateSummaryToEnglish = async () => {
    const sourceText = (voiceDraft.original_transcript || voiceDraft.description || currentInput).trim();
    if (!sourceText) return;
    setSarvamProcessing(true);
    setProviderNotice('');
    try {
      const res = await voiceService.normalizeTranscript(
        sourceText,
        voiceDraft.transcript_language_code || (isTamilLocale ? 'ta-IN' : 'en-IN'),
        true,
        false
      );
      if (res?.data?.translated_transcript) {
        setVoiceDraft((prev) => ({
          ...prev,
          original_transcript: res.data.original_transcript || sourceText,
          translated_transcript: res.data.translated_transcript,
        }));
      } else if (res?.data?.translation_fallback) {
        setProviderNotice(res.data.translation_message || t('voiceAssistant.sarvamFallbackNotice'));
      }
    } catch {
      setProviderNotice(t('voiceAssistant.sarvamFallbackNotice'));
    } finally {
      setSarvamProcessing(false);
    }
  };

  const buildSummarySpeechText = () => {
    if (isTamilLocale) {
      return `புகார் சுருக்கம்: பெயர் ${voiceDraft.reporter_name || 'அடையாளம் மறைப்பு'}, மாவட்டம் ${voiceDraft.district || '-'}, வழித்தடம் ${voiceDraft.route_number || '-'}, நிறுத்தம் ${voiceDraft.boarding_stop || '-'}, தேதி ${voiceDraft.incident_date} ${voiceDraft.incident_time_only}, விவரம் ${voiceDraft.description || '-'}.`;
    }
    return `Complaint summary: Name ${voiceDraft.reporter_name || 'Anonymous'}, District ${voiceDraft.district || 'Not set'}, Route ${voiceDraft.route_number || 'Not set'}, Bus Stop ${voiceDraft.boarding_stop || 'Not set'}, Date and time ${voiceDraft.incident_date} at ${voiceDraft.incident_time_only}, Incident ${voiceDraft.description || 'Not provided'}.`;
  };

  const handleReadSummary = () => {
    speakOrShowFallback(buildSummarySpeechText());
  };

  const effectiveSummaryCategory =
    summaryCategory || voiceDraft.category || inferVoiceComplaintCategory(voiceDraft.description);
  const effectiveSummaryDate = (voiceDraft.incident_date || summaryDate || '').trim();
  const effectiveSummaryTime = (voiceDraft.incident_time_only || summaryTime || '').trim();
  const effectiveSummaryAnonymous = Boolean(voiceDraft.is_anonymous || summaryAnonymous);

  /** Build query params preserving voice draft when user explicitly clicks Edit Complaint. */
  const handleEditInComplaintForm = () => {
    if (submittingComplaint) return;
    const params = new URLSearchParams();
    if (voiceDraft.reporter_name) params.set('reporter_name', voiceDraft.reporter_name);
    if (effectiveSummaryAnonymous) params.set('anonymous', '1');
    if (voiceDraft.district) params.set('district', voiceDraft.district);
    if (voiceDraft.route_number) params.set('route_number', voiceDraft.route_number);
    if (voiceDraft.boarding_stop) params.set('boarding_stop', voiceDraft.boarding_stop);
    if (effectiveSummaryDate) params.set('incident_date', effectiveSummaryDate);
    if (effectiveSummaryTime) params.set('incident_time_only', effectiveSummaryTime);
    if (voiceDraft.description) params.set('description', voiceDraft.description);
    if (voiceDraft.original_transcript) params.set('original_transcript', voiceDraft.original_transcript);
    if (voiceDraft.translated_transcript) params.set('translated_transcript', voiceDraft.translated_transcript);
    if (voiceDraft.transcript_language_code) params.set('transcript_language_code', voiceDraft.transcript_language_code);
    if (effectiveSummaryCategory) params.set('category', effectiveSummaryCategory);

    const targetPath = location.pathname.startsWith('/dashboard') ? '/dashboard/register' : '/complaints';
    setShowCancelConfirm(false);
    setSubmitError('');
    setIsOpen(false);
    navigate(`${targetPath}?${params.toString()}`);
  };

  /** Validate, submit complaint directly to backend API, and route to Success Page. */
  const handleConfirmComplaintSubmit = async () => {
    if (vaSubmitLockRef.current || submittingComplaint) return;
    setShowCancelConfirm(false);

    const district = (voiceDraft.district || '').trim();
    const routeNumber = (voiceDraft.route_number || '').trim();
    const boardingStop = (voiceDraft.boarding_stop || '').trim();
    const description = (voiceDraft.description || '').trim();

    if (!district || !routeNumber || !boardingStop || description.length < 10) {
      setErrorCode('');
      const msg =
        district && routeNumber && boardingStop && description.length < 10
          ? t('voiceAssistant.validationDescMin')
          : t('voiceAssistant.validationRequiredFields');
      setSubmitError(msg);
      setTtsVisibleFallback(msg);
      return;
    }

    vaSubmitLockRef.current = true;
    setSubmittingComplaint(true);
    setSubmitError('');

    try {
      const evidenceFiles = [];
      if (pendingAudioEvidence?.file instanceof File) {
        evidenceFiles.push({ file: pendingAudioEvidence.file });
      } else if (pendingAudioEvidence?.blob) {
        evidenceFiles.push({
          file: new File(
            [pendingAudioEvidence.blob],
            pendingAudioEvidence.fileName || 'voice-complaint-audio.webm',
            { type: pendingAudioEvidence.mimeType || 'audio/webm' }
          ),
        });
      }

      const reporterName = (voiceDraft.reporter_name || '').trim();
      const payload = {
        idempotency_key: idempotencyKey,
        reporter_name: reporterName || undefined,
        language_code: language,
        is_anonymous: effectiveSummaryAnonymous,
        district,
        town_area: (voiceDraft.town_area || district || boardingStop).trim(),
        route_number: routeNumber,
        boarding_stop: boardingStop,
        location_source: 'manual',
        location_consent: false,
        incident_date: effectiveSummaryDate || new Date().toISOString().slice(0, 10),
        incident_time_only: effectiveSummaryTime || new Date().toTimeString().slice(0, 5),
        category: effectiveSummaryCategory || 'other_bus_issue',
        description,
        priority: 'medium',
        confirmed: true,
        ...(voiceDraft.original_transcript ? { voice_original_transcript: voiceDraft.original_transcript } : {}),
        ...(voiceDraft.translated_transcript
          ? { voice_translated_transcript: voiceDraft.translated_transcript }
          : {}),
        ...(voiceDraft.transcript_language_code
          ? { voice_language_code: voiceDraft.transcript_language_code }
          : {}),
      };

      const res = await complaintService.createComplaint(payload, evidenceFiles);
      if (!res?.success || !res?.data?.tracking_code) {
        throw new Error(res?.message || 'Complaint confirmation failed: tracking ID missing from server response.');
      }

      const receiptPayload = {
        ...res.data,
        tracking_code: res.data.tracking_code,
        reporter_name: res.data.reporter_name || (effectiveSummaryAnonymous ? '' : reporterName),
        is_anonymous: effectiveSummaryAnonymous,
        category: res.data.category || payload.category,
        route_number: res.data.route_number || routeNumber,
        district: res.data.district || district,
        town_area: res.data.town_area || payload.town_area,
        boarding_stop: res.data.boarding_stop || boardingStop,
        status: res.data.status || 'submitted',
        created_at: res.data.created_at || new Date().toISOString(),
        department_routing: res.data.department_routing || null,
        receipt_token: res.data.receipt_token || '',
      };

      try {
        if (typeof window !== 'undefined' && window.sessionStorage) {
          window.sessionStorage.setItem(LAST_SUBMITTED_COMPLAINT_KEY, JSON.stringify(receiptPayload));
        }
      } catch {
        // Ignore storage errors so success navigation is never blocked
      }

      handleCancelClear();
      setSummaryCategory('');
      setSummaryAnonymous(false);
      setSubmitError('');
      setIdempotencyKey(generateVoiceIdempotencyKey());
      setIsOpen(false);

      showToast({
        variant: 'success',
        title: t('complaints.toastRegisteredTitle'),
        message: t('complaints.toastRegisteredMsg', { code: res.data.tracking_code }),
      });

      const successRoute = location.pathname.startsWith('/dashboard')
        ? '/dashboard/complaints/success'
        : '/complaints/success';
      navigate(successRoute, {
        replace: true,
        state: { submittedResult: receiptPayload },
      });
    } catch (err) {
      // Preserve draft & audio evidence on failure so user can safely retry with same idempotencyKey
      setSubmitError(translateApiError(err, t));
    } finally {
      vaSubmitLockRef.current = false;
      setSubmittingComplaint(false);
    }
  };

  /** Confirm discard of voice draft without accidentally erasing typed/spoken data. */
  const handleConfirmDiscardVoiceComplaint = () => {
    handleCancelClear();
    setSummaryCategory('');
    setSummaryAnonymous(false);
    setSubmitError('');
    setShowCancelConfirm(false);
    setIdempotencyKey(generateVoiceIdempotencyKey());
  };

  return (
    <aside className="va-dock" aria-label={t('voiceAssistant.panelTitle')}>
      {!isOpen ? (
        <button
          type="button"
          className="va-fab"
          aria-label={t('voiceAssistant.fabAria')}
          onClick={() => setIsOpen(true)}
        >
          <Mic size={19} aria-hidden="true" />
          <span>{t('voiceAssistant.fabLabel')}</span>
        </button>
      ) : (
        <section className="va-panel" role="dialog" aria-label={t('voiceAssistant.panelTitle')}>
          <header className="va-header">
            <div>
              <h2 className="va-header__title">{t('voiceAssistant.panelTitle')}</h2>
              <p className="va-header__sub">{t('voiceAssistant.panelSubtitle')}</p>
            </div>
            <button
              type="button"
              className="va-close-btn"
              aria-label={t('voiceAssistant.closeAria')}
              onClick={() => setIsOpen(false)}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>

          <div className="va-body">
            {/* Welcome Card */}
            <div className="va-card">
              <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.45 }}>{welcomeText}</p>
              <div className="va-controls-row">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  leftIcon={<Volume2 size={14} />}
                  onClick={() => speakOrShowFallback(welcomeText)}
                >
                  {t('voiceAssistant.readWelcomeBtn')}
                </Button>
              </div>
            </div>

            {/* Language + Microphone Consent */}
            <div className="va-card">
              <Dropdown
                label={t('voiceAssistant.langLabel')}
                value={voiceModeLang}
                onChange={(e) => handleLanguageSelect(e.target.value)}
                options={[
                  { value: 'ta-IN', label: t('voiceAssistant.langTa') },
                  { value: 'en-IN', label: t('voiceAssistant.langEn') },
                  { value: 'auto', label: t('voiceAssistant.langAuto') },
                ]}
              />
              {voiceModeLang === 'auto' && (
                <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
                  {t('voiceAssistant.tanglishNote')}
                </p>
              )}

              <div style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                <strong>{t('voiceAssistant.consentTitle')}:</strong> {t('voiceAssistant.consentBody')}
              </div>
              <label style={{ display: 'flex', alignItems: 'flex-start', gap: '0.45rem', fontSize: '0.84rem' }}>
                <input
                  type="checkbox"
                  checked={micConsent}
                  onChange={(e) => {
                    setMicConsent(e.target.checked);
                    if (e.target.checked && errorCode === 'consent_required') setErrorCode('');
                  }}
                />
                <span>{t('voiceAssistant.consentCheckbox')}</span>
              </label>
            </div>

            {/* ONE Centralized Microphone Control */}
            <div className="va-mic-stage" role="status" aria-live="polite">
              <button
                type="button"
                className="va-mic-orb"
                data-listening={listenState === 'listening' || sarvamRecording}
                disabled={sarvamProcessing}
                onClick={listenState === 'listening' || sarvamRecording ? handleStopListening : handleStartListening}
                aria-label={
                  sarvamRecording
                    ? t('voiceAssistant.stopSarvamBtn')
                    : listenState === 'listening'
                    ? t('voiceAssistant.stopBtn')
                    : t('voiceAssistant.startBtn')
                }
              >
                {listenState === 'listening' || sarvamRecording ? <MicOff size={22} /> : <Mic size={22} />}
              </button>
              <div style={{ flex: 1 }}>
                <div className="va-waveform" data-listening={listenState === 'listening' || sarvamRecording} aria-hidden="true">
                  <span className="va-wave-bar" />
                  <span className="va-wave-bar" />
                  <span className="va-wave-bar" />
                  <span className="va-wave-bar" />
                  <span className="va-wave-bar" />
                </div>
                <div style={{ fontSize: '0.82rem', fontWeight: 600 }}>
                  {sarvamProcessing
                    ? t('voiceAssistant.transcribingLabel')
                    : clipRecording
                    ? t('voiceAssistant.statusRecordingClip')
                    : listenState === 'listening' || sarvamRecording
                    ? t('voiceAssistant.statusListening')
                    : listenState === 'paused'
                    ? t('voiceAssistant.statusPaused')
                    : t('voiceAssistant.statusIdle')}
                </div>
              </div>
            </div>

            <div className="va-controls-row">
              {(listenState === 'listening' || sarvamRecording) && (
                <Button type="button" size="sm" variant="outline" leftIcon={<Pause size={14} />} onClick={handlePauseListening}>
                  {t('voiceAssistant.pauseBtn')}
                </Button>
              )}
              <Button type="button" size="sm" variant="outline" leftIcon={<Trash2 size={14} />} onClick={handleCancelClear}>
                {t('voiceAssistant.cancelBtn')}
              </Button>
            </div>

            {providerNotice && <Alert variant="info">{providerNotice}</Alert>}

            {errorCode && (
              <Alert variant="warning">{t(`voiceAssistant.errors.${errorCode}`)}</Alert>
            )}

            {ttsVisibleFallback && (
              <Alert variant="info" title={t('voiceAssistant.ttsFallbackNotice')}>
                {ttsVisibleFallback}
              </Alert>
            )}

            {/* Guided 7-Question Flow OR Summary Review */}
            {!showSummary ? (
              <div className="va-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <span className="va-step-pill">
                    {t('voiceAssistant.questionStep', { step: currentQuestion.step, total: VOICE_QUESTIONS.length })}
                  </span>
                  {currentQuestion.optional && (
                    <span style={{ fontSize: '0.75rem', color: 'var(--color-text-muted)' }}>
                      {t('voiceAssistant.optionalBadge')}
                    </span>
                  )}
                </div>

                <h3 style={{ margin: 0, fontSize: '1rem' }}>{questionPromptText}</h3>
                <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--color-text-muted)' }}>{questionHintText}</p>

                <div className="va-controls-row">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    leftIcon={<Volume2 size={14} />}
                    onClick={() => speakOrShowFallback(questionPromptText)}
                  >
                    {t('voiceAssistant.readAloudBtn')}
                  </Button>
                  <Button type="button" size="sm" variant="outline" leftIcon={<RotateCcw size={14} />} onClick={handleRepeatStep}>
                    {t('voiceAssistant.repeatBtn')}
                  </Button>
                </div>

                <Input
                  label={t('voiceAssistant.transcriptLabel')}
                  multiline
                  rows={3}
                  value={currentInput}
                  onChange={(e) => setCurrentInput(e.target.value)}
                  placeholder={t('voiceAssistant.transcriptPlaceholder')}
                />

                {currentQuestion.key === 'wants_evidence' && (
                  <div className="stack-xs">
                    <strong style={{ fontSize: '0.82rem' }}>{t('voiceAssistant.audioEvidenceTitle')}</strong>
                    <div className="va-controls-row">
                      {!clipRecording ? (
                        <Button type="button" size="sm" variant="outline" onClick={handleStartAudioClip}>
                          {t('voiceAssistant.recordClipBtn')}
                        </Button>
                      ) : (
                        <Button type="button" size="sm" variant="danger" onClick={handleStopAudioClip}>
                          {t('voiceAssistant.stopClipBtn')}
                        </Button>
                      )}
                      {pendingAudioEvidence && (
                        <Button type="button" size="sm" variant="outline" onClick={clearAudioEvidence}>
                          {t('voiceAssistant.deleteClipBtn')}
                        </Button>
                      )}
                    </div>
                    {pendingAudioEvidence && (
                      <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--color-primary-dark)' }}>
                        {t('voiceAssistant.clipReadyNotice')} ({pendingAudioEvidence.fileName})
                      </p>
                    )}
                  </div>
                )}

                <div className="va-controls-row">
                  {stepIdx > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const prevStep = stepIdx - 1;
                        setStepIdx(prevStep);
                        const prevKey = VOICE_QUESTIONS[prevStep].key;
                        setCurrentInput(String(voiceDraft[prevKey] || ''));
                      }}
                    >
                      {t('voiceAssistant.backStepBtn')}
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="primary" onClick={() => commitCurrentStepAndAdvance(false)}>
                    {t('voiceAssistant.saveStepBtn')}
                  </Button>
                  {currentQuestion.optional && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      leftIcon={<SkipForward size={14} />}
                      onClick={() => commitCurrentStepAndAdvance(true)}
                    >
                      {t('voiceAssistant.skipBtn')}
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="outline" onClick={() => setShowSummary(true)}>
                    {t('voiceAssistant.viewSummaryBtn')}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="va-card">
                <h3 style={{ margin: 0, fontSize: '1rem' }}>{t('voiceAssistant.summaryTitle')}</h3>
                <Alert variant="info">{t('voiceAssistant.summaryNotice')}</Alert>

                <div className="va-summary-item">
                  <Input
                    label={VOICE_QUESTIONS[0][isTamilLocale ? 'ta' : 'en']}
                    value={voiceDraft.reporter_name}
                    onChange={(e) => setVoiceDraft((p) => ({ ...p, reporter_name: e.target.value, is_anonymous: false }))}
                  />
                  <Input
                    label={VOICE_QUESTIONS[1][isTamilLocale ? 'ta' : 'en']}
                    value={voiceDraft.district}
                    onChange={(e) => setVoiceDraft((p) => ({ ...p, district: e.target.value }))}
                  />
                  <Input
                    label={VOICE_QUESTIONS[2][isTamilLocale ? 'ta' : 'en']}
                    value={voiceDraft.route_number}
                    onChange={(e) => setVoiceDraft((p) => ({ ...p, route_number: e.target.value }))}
                  />
                  <Input
                    label={VOICE_QUESTIONS[3][isTamilLocale ? 'ta' : 'en']}
                    value={voiceDraft.boarding_stop}
                    onChange={(e) => setVoiceDraft((p) => ({ ...p, boarding_stop: e.target.value }))}
                  />
                  <Input
                    label={VOICE_QUESTIONS[5][isTamilLocale ? 'ta' : 'en']}
                    multiline
                    rows={3}
                    value={voiceDraft.description}
                    onChange={(e) => setVoiceDraft((p) => ({ ...p, description: e.target.value }))}
                  />
                  {voiceDraft.original_transcript && (
                    <Input
                      label={t('voiceAssistant.originalTranscriptLabel')}
                      multiline
                      rows={2}
                      value={voiceDraft.original_transcript}
                      onChange={(e) => setVoiceDraft((p) => ({ ...p, original_transcript: e.target.value }))}
                    />
                  )}
                  {voiceDraft.translated_transcript && (
                    <Input
                      label={t('voiceAssistant.translatedTranscriptLabel')}
                      multiline
                      rows={2}
                      value={voiceDraft.translated_transcript}
                      onChange={(e) => setVoiceDraft((p) => ({ ...p, translated_transcript: e.target.value }))}
                    />
                  )}
                </div>

                <div className="va-controls-row">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    leftIcon={<Volume2 size={14} />}
                    onClick={handleReadSummary}
                    disabled={submittingComplaint}
                  >
                    {t('voiceAssistant.readSummaryBtn')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={sarvamProcessing}
                    disabled={submittingComplaint}
                    onClick={handleTranslateSummaryToEnglish}
                  >
                    {t('voiceAssistant.translateEnBtn')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={submittingComplaint}
                    onClick={() => setShowSummary(false)}
                  >
                    {t('voiceAssistant.backStepBtn')}
                  </Button>
                </div>

                <Dropdown
                  label={t('voiceAssistant.categoryLabel')}
                  value={effectiveSummaryCategory}
                  onChange={(e) => setSummaryCategory(e.target.value)}
                  options={COMPLAINT_CATEGORY_IDS.map((catId) => ({
                    value: catId,
                    label: t(`categories.${catId}.title`),
                  }))}
                />

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
                  <Input
                    label={t('voiceAssistant.incidentDateLabel')}
                    type="date"
                    value={effectiveSummaryDate}
                    onChange={(e) => setSummaryDate(e.target.value)}
                  />
                  <Input
                    label={t('voiceAssistant.incidentTimeLabel')}
                    type="time"
                    value={effectiveSummaryTime}
                    onChange={(e) => setSummaryTime(e.target.value)}
                  />
                </div>

                <label style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', fontSize: '0.84rem' }}>
                  <input
                    type="checkbox"
                    checked={effectiveSummaryAnonymous}
                    onChange={(e) => setSummaryAnonymous(e.target.checked)}
                  />
                  <span>{t('voiceAssistant.anonymousLabel')}</span>
                </label>

                {submittingComplaint && (
                  <Alert variant="info" role="status">
                    {t('voiceAssistant.submittingStatus')}
                  </Alert>
                )}

                {submitError && (
                  <Alert variant="danger" title={t('voiceAssistant.submitErrTitle')}>
                    {submitError}
                  </Alert>
                )}

                {showCancelConfirm && (
                  <Alert variant="warning" title={t('voiceAssistant.cancelConfirmTitle')}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      <span>{t('voiceAssistant.cancelConfirmBody')}</span>
                      <div className="va-controls-row">
                        <Button
                          type="button"
                          size="sm"
                          variant="danger"
                          onClick={handleConfirmDiscardVoiceComplaint}
                        >
                          {t('voiceAssistant.cancelConfirmYesBtn')}
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => setShowCancelConfirm(false)}
                        >
                          {t('voiceAssistant.cancelConfirmKeepBtn')}
                        </Button>
                      </div>
                    </div>
                  </Alert>
                )}

                <div className="va-controls-row">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    leftIcon={<Send size={14} />}
                    loading={submittingComplaint}
                    disabled={submittingComplaint}
                    onClick={handleConfirmComplaintSubmit}
                  >
                    {submittingComplaint
                      ? t('voiceAssistant.submittingStatus')
                      : t('voiceAssistant.confirmComplaintBtn')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    leftIcon={<Edit3 size={14} />}
                    disabled={submittingComplaint}
                    onClick={handleEditInComplaintForm}
                  >
                    {t('voiceAssistant.editComplaintBtn')}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={submittingComplaint}
                    onClick={() => setShowCancelConfirm(true)}
                  >
                    {t('voiceAssistant.cancelComplaintBtn')}
                  </Button>
                </div>
              </div>
            )}

            {/* Accessible Visible Navigation Alternatives */}
            <div className="va-card">
              <strong style={{ fontSize: '0.82rem' }}>{t('voiceAssistant.navHeading')}</strong>
              <div className="va-nav-grid">
                <Button type="button" size="sm" variant="outline" onClick={() => applyNavigationCommand('open_complaint_form')}>
                  {t('voiceAssistant.navOpenForm')}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => applyNavigationCommand('open_dashboard')}>
                  {t('voiceAssistant.navDashboard')}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => applyNavigationCommand('track_complaint')}>
                  {t('voiceAssistant.navTrack')}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => applyNavigationCommand('go_back')}>
                  {t('voiceAssistant.navBack')}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => applyNavigationCommand('read_summary')}>
                  {t('voiceAssistant.navReadSummary')}
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={() => applyNavigationCommand('change_language')}>
                  {t('voiceAssistant.navSwitchLang')}
                </Button>
              </div>
            </div>
          </div>
        </section>
      )}
    </aside>
  );
}
