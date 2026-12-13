import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  Edit3,
  Languages,
  Send,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';
import { LAST_SUBMITTED_COMPLAINT_KEY } from './ComplaintSuccessPage';
import { PageHeader } from '../components/common/PageHeader';
import { EvidenceUploadPanel } from '../components/evidence/EvidenceUploadPanel';
import { LocationSelector } from '../components/location/LocationSelector';
import { Alert, Button, Card, Dropdown, Input, StatusBadge } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useVoiceAssistant } from '../context/VoiceAssistantContext';
import { COMPLAINT_CATEGORY_IDS } from '../data/homepageContent';
import { translateApiError } from '../i18n/errorTranslator';
import { useTranslation } from '../i18n/useTranslation';
import { aiService } from '../services/aiService';
import { complaintService } from '../services/complaintService';
import { FALLBACK_TN_DISTRICTS } from '../services/locationService';
import { speakVoicePrompt, stopVoicePrompt } from '../services/voiceEngine';
import { voiceService } from '../services/voiceService';
import { cleanupComplaintText } from '../utils/voiceFieldParsers';
import './ComplaintsPage.css';

function generateIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `wbr-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const TOTAL_STEPS = 6;
const AUTO_DRAFT_STORAGE_KEY = 'wbr_auto_complaint_draft';

export function ComplaintsPage() {
  const { isAuthenticated, user } = useAuth();
  const { showToast } = useToast();
  const { language, setLanguage, t } = useTranslation();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();

  const todayStr = new Date().toISOString().slice(0, 10);
  const initialCategory = searchParams.get('category') || '';
  const initialDescription = searchParams.get('description') || '';
  const initialReporterName = searchParams.get('reporter_name') || '';
  const initialAnonymous = searchParams.get('anonymous') === '1';
  const initialDistrict = searchParams.get('district') || '';
  const initialRoute = searchParams.get('route_number') || '';
  const initialStop = searchParams.get('boarding_stop') || '';
  const initialIncidentDate = searchParams.get('incident_date') || todayStr;
  const initialIncidentTime = searchParams.get('incident_time_only') || '09:00';
  const { voiceDraft, pendingAudioEvidence, clearAudioEvidence, openAssistant } = useVoiceAssistant();
  const initialVoiceOriginal = searchParams.get('original_transcript') || voiceDraft?.original_transcript || '';
  const initialVoiceTranslated = searchParams.get('translated_transcript') || voiceDraft?.translated_transcript || '';
  const initialVoiceLang =
    searchParams.get('transcript_language_code') || voiceDraft?.transcript_language_code || (language === 'ta' ? 'ta-IN' : 'en-IN');

  const [currentStep, setCurrentStep] = useState(1);
  const [highestVisitedStep, setHighestVisitedStep] = useState(1);
  const [idempotencyKey, setIdempotencyKey] = useState(generateIdempotencyKey);

  const [form, setForm] = useState({
    reporter_name: initialReporterName || user?.full_name || '',
    reporter_phone: user?.phone || '',
    reporter_email: user?.email || '',
    preferred_language: user?.preferred_language || language,
    is_anonymous: initialAnonymous,
    district: initialDistrict,
    town_area: '',
    route_number: initialRoute,
    bus_operator: '',
    bus_registration: '',
    boarding_stop: initialStop,
    latitude: null,
    longitude: null,
    location_source: 'manual',
    location_consent: false,
    incident_date: initialIncidentDate,
    incident_time_only: initialIncidentTime,
    category: initialCategory,
    description: initialDescription,
    additional_info: '',
    confirmed: false,
  });

  const [voiceLocale, setVoiceLocale] = useState(language === 'ta' ? 'ta-IN' : 'en-IN');
  const [availableDistricts, setAvailableDistricts] = useState(FALLBACK_TN_DISTRICTS);
  const [locationSearchQuery, setLocationSearchQuery] = useState('');
  const [translatingDesc, setTranslatingDesc] = useState(false);
  const [translatedDesc, setTranslatedDesc] = useState(initialVoiceTranslated);
  const [speakingSummary, setSpeakingSummary] = useState(false);

  const [evidenceFiles, setEvidenceFiles] = useState([]);
  const [errorKeys, setErrorKeys] = useState({});
  const [evidenceErrorParams, setEvidenceErrorParams] = useState({});
  const [uploadProgress, setUploadProgress] = useState(null);
  const [aiPreview, setAiPreview] = useState(null);
  const [savingDraft, setSavingDraft] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitErrorMsg, setSubmitErrorMsg] = useState('');
  const [invalidStepTarget, setInvalidStepTarget] = useState(null);
  const [showCancelConfirm, setShowCancelConfirm] = useState(false);
  const submitLockRef = useRef(false);
  const evidenceFilesRef = useRef([]);

  useEffect(() => {
    setVoiceLocale(language === 'ta' ? 'ta-IN' : 'en-IN');
  }, [language]);

  // Synchronize answers spoken in the centralized AI Voice Assistant directly into form inputs
  useEffect(() => {
    if (!voiceDraft) return;
    const hasSpokenData =
      voiceDraft.reporter_name ||
      voiceDraft.is_anonymous ||
      voiceDraft.district ||
      voiceDraft.route_number ||
      voiceDraft.boarding_stop ||
      voiceDraft.description ||
      voiceDraft.category;
    if (!hasSpokenData) return;

    setForm((prev) => ({
      ...prev,
      reporter_name: voiceDraft.reporter_name || prev.reporter_name,
      is_anonymous: Boolean(voiceDraft.is_anonymous || prev.is_anonymous),
      district: voiceDraft.district || prev.district,
      town_area: voiceDraft.town_area || voiceDraft.district || prev.town_area,
      boarding_stop: voiceDraft.boarding_stop || prev.boarding_stop,
      route_number: voiceDraft.route_number || prev.route_number,
      incident_date: voiceDraft.incident_date || prev.incident_date,
      incident_time_only: voiceDraft.incident_time_only || prev.incident_time_only,
      category: voiceDraft.category || prev.category,
      description: voiceDraft.description || prev.description,
    }));
    if (voiceDraft.translated_transcript) {
      setTranslatedDesc((prev) => prev || voiceDraft.translated_transcript);
    }
  }, [voiceDraft]);

  useEffect(() => {
    evidenceFilesRef.current = evidenceFiles;
  }, [evidenceFiles]);

  useEffect(() => {
    return () => {
      evidenceFilesRef.current.forEach((item) => {
        if (item.previewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(item.previewUrl);
        }
      });
    };
  }, []);

  // Attach user-approved audio evidence clip recorded in Voice Assistant
  useEffect(() => {
    if (!pendingAudioEvidence?.blob) return;
    const clipFile = new File(
      [pendingAudioEvidence.blob],
      pendingAudioEvidence.fileName || 'voice-evidence.webm',
      { type: pendingAudioEvidence.blob.type || 'audio/webm' }
    );
    const clipUrl = pendingAudioEvidence.previewUrl || '';
    setEvidenceFiles((prev) => {
      if (prev.some((p) => p.name === clipFile.name)) return prev;
      return [
        ...prev,
        {
          id: `va-clip-${Date.now()}`,
          file: clipFile,
          name: clipFile.name,
          kind: 'audio',
          size: clipFile.size,
          previewUrl: clipUrl,
        },
      ];
    });
    clearAudioEvidence({ keepUrl: true });
  }, [pendingAudioEvidence, clearAudioEvidence]);

  // Apply query params whenever Voice Assistant navigates or updates searchParams
  useEffect(() => {
    const hasVoiceParams =
      initialReporterName ||
      initialAnonymous ||
      initialDistrict ||
      initialRoute ||
      initialStop ||
      initialDescription ||
      initialCategory;
    if (!hasVoiceParams) return;
    setForm((prev) => ({
      ...prev,
      reporter_name: initialReporterName || prev.reporter_name,
      is_anonymous: initialAnonymous || prev.is_anonymous,
      district: initialDistrict || prev.district,
      route_number: initialRoute || prev.route_number,
      boarding_stop: initialStop || prev.boarding_stop,
      incident_date: initialIncidentDate || prev.incident_date,
      incident_time_only: initialIncidentTime || prev.incident_time_only,
      description: initialDescription || prev.description,
      category: initialCategory || prev.category,
    }));
  }, [
    initialReporterName,
    initialAnonymous,
    initialDistrict,
    initialRoute,
    initialStop,
    initialIncidentDate,
    initialIncidentTime,
    initialDescription,
    initialCategory,
  ]);

  // Auto-populate authenticated user details without overwriting manual edits
  useEffect(() => {
    if (!user) return;
    setForm((prev) => ({
      ...prev,
      reporter_name: prev.reporter_name || user.full_name || '',
      reporter_phone: prev.reporter_phone || user.phone || '',
      reporter_email: prev.reporter_email || user.email || '',
      preferred_language: prev.preferred_language || user.preferred_language || language,
    }));
  }, [user, language]);

  // Load saved draft for authenticated users
  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    complaintService
      .getDraft()
      .then((res) => {
        if (!active || !res?.data?.has_draft || !res.data.draft) return;
        const saved = res.data.draft;
        setForm((prev) => ({
          ...prev,
          ...saved,
          reporter_name: initialReporterName || saved.reporter_name || prev.reporter_name,
          is_anonymous: initialAnonymous || Boolean(saved.is_anonymous),
          district: initialDistrict || saved.district || '',
          route_number: initialRoute || saved.route_number || '',
          boarding_stop: initialStop || saved.boarding_stop || '',
          incident_date: searchParams.get('incident_date') || saved.incident_date || prev.incident_date,
          incident_time_only: searchParams.get('incident_time_only') || saved.incident_time_only || prev.incident_time_only,
          category: initialCategory || saved.category || '',
          description: initialDescription || saved.description || '',
          confirmed: false,
        }));
        const restoredStep = Math.min(5, Math.max(1, res.data.current_step || 1));
        setCurrentStep(restoredStep);
        setHighestVisitedStep(restoredStep);
        setDraftRestored(true);
      })
      .catch(() => {
        // Ignore if backend unavailable
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, initialCategory, initialDescription]);

  // Auto-restore local incomplete draft when not authenticated and no voice URL params
  useEffect(() => {
    if (isAuthenticated) return;
    if (initialDistrict || initialRoute || initialStop || initialDescription || initialCategory) return;
    try {
      const raw = typeof window !== 'undefined' && window.localStorage
        ? window.localStorage.getItem(AUTO_DRAFT_STORAGE_KEY)
        : null;
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed?.form && (parsed.form.district || parsed.form.route_number || parsed.form.boarding_stop || parsed.form.description)) {
        setForm((prev) => ({ ...prev, ...parsed.form, confirmed: false }));
        const restoredStep = Math.min(5, Math.max(1, Number(parsed.currentStep) || 1));
        setCurrentStep(restoredStep);
        setHighestVisitedStep(restoredStep);
        setDraftRestored(true);
      }
    } catch {
      // ignore corrupted localStorage draft
    }
  }, [isAuthenticated, initialDistrict, initialRoute, initialStop, initialDescription, initialCategory]);

  // Automatically save incomplete form progress (never submits a final complaint)
  useEffect(() => {
    const hasProgress = Boolean(
      form.district || form.town_area || form.route_number || form.boarding_stop || form.category || form.description
    );
    if (!hasProgress) return undefined;
    const timer = setTimeout(() => {
      const safeDraft = { ...form, confirmed: false };
      try {
        if (typeof window !== 'undefined' && window.localStorage) {
          window.localStorage.setItem(AUTO_DRAFT_STORAGE_KEY, JSON.stringify({ currentStep, form: safeDraft }));
        }
      } catch {
        // ignore quota errors
      }
      if (isAuthenticated) {
        complaintService.saveDraft(currentStep, safeDraft).catch(() => {});
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [form, currentStep, isAuthenticated]);

  const handleFieldChange = (field) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setForm((prev) => ({ ...prev, [field]: value }));
    setErrorKeys((prev) => ({ ...prev, [field]: '' }));
    if (field === 'preferred_language' && (value === 'en' || value === 'ta')) {
      setLanguage(value);
    }
  };

  const validateStep = (step) => {
    const nextErrors = {};
    if (step === 1) {
      if (!form.is_anonymous && form.reporter_name.trim().length < 2) {
        nextErrors.reporter_name = 'complaints.wizard.validation.nameRequired';
      }
      const digits = form.reporter_phone.replace(/[\s\-()+]/g, '');
      if (!form.is_anonymous && !/^\d{10,15}$/.test(digits)) {
        nextErrors.reporter_phone = 'complaints.wizard.validation.phoneInvalid';
      }
      if (form.reporter_email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.reporter_email.trim())) {
        nextErrors.reporter_email = 'auth.validation.emailInvalid';
      }
    } else if (step === 2) {
      if (!form.district.trim()) nextErrors.district = 'complaints.wizard.validation.districtRequired';
      if (!form.town_area.trim()) nextErrors.town_area = 'complaints.wizard.validation.townRequired';
      if (!form.route_number.trim()) nextErrors.route_number = 'complaints.validation.routeRequired';
      if (!form.boarding_stop.trim()) nextErrors.boarding_stop = 'complaints.validation.stopRequired';
      if (!form.incident_date) nextErrors.incident_date = 'complaints.wizard.validation.dateRequired';
      if (!form.incident_time_only) nextErrors.incident_time_only = 'complaints.wizard.validation.timeRequired';
    } else if (step === 3) {
      if (!form.category) nextErrors.category = 'complaints.validation.categoryRequired';
    } else if (step === 4) {
      if (form.description.trim().length < 10) {
        nextErrors.description = 'complaints.validation.descMinLength';
      }
    } else if (step === 6) {
      if (!form.confirmed) {
        nextErrors.confirmed = 'complaints.wizard.validation.confirmRequired';
      }
    }

    setErrorKeys((prev) => ({ ...prev, ...nextErrors }));
    return Object.keys(nextErrors).length === 0;
  };

  const goToStep = (targetStep) => {
    if (targetStep < currentStep) {
      setCurrentStep(targetStep);
      return;
    }
    if (validateStep(currentStep)) {
      setCurrentStep(targetStep);
      setHighestVisitedStep((prev) => Math.max(prev, targetStep));
    }
  };

  const handleNext = () => {
    if (validateStep(currentStep)) {
      const next = Math.min(TOTAL_STEPS, currentStep + 1);
      setCurrentStep(next);
      setHighestVisitedStep((prev) => Math.max(prev, next));
    }
  };

  const handleBack = () => {
    setCurrentStep((prev) => Math.max(1, prev - 1));
  };

  const revokeItemUrls = (items) => {
    items.forEach((item) => {
      if (item.previewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(item.previewUrl);
      }
    });
  };

  const handleAddEvidenceFiles = (accepted) => {
    setErrorKeys((prev) => ({ ...prev, evidence: '' }));
    setEvidenceErrorParams({});
    setEvidenceFiles((prev) => [...prev, ...accepted]);
  };

  const removeEvidenceFile = (id) => {
    setEvidenceFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target) revokeItemUrls([target]);
      return prev.filter((f) => f.id !== id);
    });
    setErrorKeys((prev) => ({ ...prev, evidence: '' }));
    setEvidenceErrorParams({});
  };

  const handlePolishDescription = () => {
    if (!form.description.trim()) return;
    setForm((prev) => ({ ...prev, description: cleanupComplaintText(prev.description) }));
  };

  const handleTranslateTamilDescription = async () => {
    if (!form.description.trim()) return;
    setTranslatingDesc(true);
    try {
      const res = await voiceService.normalizeTranscript(form.description, 'ta-IN', true, false);
      const translated = res?.data?.translated_transcript;
      if (translated) {
        setTranslatedDesc(translated);
      } else {
        showToast({
          variant: 'info',
          title: t('complaints.title'),
          message: res?.data?.translation_message || t('voiceAssistant.sarvamFallbackNotice'),
        });
      }
    } catch (err) {
      showToast({
        variant: 'warning',
        title: t('complaints.title'),
        message: translateApiError(err, t),
      });
    } finally {
      setTranslatingDesc(false);
    }
  };

  const handleListenSummary = () => {
    if (speakingSummary) {
      stopVoicePrompt();
      setSpeakingSummary(false);
      return;
    }
    const summaryText =
      voiceLocale.startsWith('ta')
        ? `புகார் சுருக்கம்: பெயர் ${form.is_anonymous ? 'அடையாளம் மறைப்பு' : form.reporter_name || '-'}, கைபேசி ${form.reporter_phone || '-'}, மாவட்டம் ${form.district || '-'}, நிறுத்தம் ${form.boarding_stop || '-'}, வழித்தடம் ${form.route_number || '-'}, தேதி ${form.incident_date} ${form.incident_time_only}, வகை ${form.category ? t(`categories.${form.category}.title`) : '-'}, விவரம் ${form.description || '-'}.`
        : `Complaint summary: Passenger ${form.is_anonymous ? 'Anonymous' : form.reporter_name || 'Not set'}, Mobile ${form.reporter_phone || 'Not set'}, District ${form.district || 'Not set'}, Bus Stop ${form.boarding_stop || 'Not set'}, Route ${form.route_number || 'Not set'}, Date ${form.incident_date} at ${form.incident_time_only}, Category ${form.category ? t(`categories.${form.category}.title`) : 'Not set'}, Description ${form.description || 'Not provided'}.`;

    speakVoicePrompt(summaryText, voiceLocale, {
      onStart: () => setSpeakingSummary(true),
      onEnd: () => setSpeakingSummary(false),
      onUnavailable: () => setSpeakingSummary(false),
    });
  };

  const handleAiTriagePreview = async () => {
    if (form.description.trim().length < 5) {
      setErrorKeys((prev) => ({ ...prev, description: 'complaints.validation.aiMinLength' }));
      return;
    }
    try {
      const res = await aiService.classify({
        text: form.description,
        boarding_stop: form.boarding_stop,
        route_number: form.route_number,
      });
      setAiPreview(res.data);
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('complaints.toastAiErrTitle'),
        message: translateApiError(err, t),
      });
    }
  };

  const handleSaveDraft = async () => {
    if (!isAuthenticated) return;
    setSavingDraft(true);
    try {
      await complaintService.saveDraft(currentStep, form);
      showToast({
        variant: 'success',
        title: t('complaints.wizard.draftSavedTitle'),
        message: t('complaints.wizard.draftSavedBody'),
      });
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('complaints.toastSubmitErrTitle'),
        message: translateApiError(err, t),
      });
    } finally {
      setSavingDraft(false);
    }
  };

  const handleFinalSubmit = async (event) => {
    event.preventDefault();
    if (submitLockRef.current || submitting) return;
    setShowCancelConfirm(false);
    setInvalidStepTarget(null);

    // Validate all mandatory steps without bouncing the user away from Step 6 unexpectedly
    for (const s of [1, 2, 3, 4, 6]) {
      if (!validateStep(s)) {
        if (s !== 6) {
          setInvalidStepTarget(s);
          setSubmitErrorMsg(`${t('complaints.wizard.missingStepSummaryErr')} ${t(`complaints.wizard.steps.${['passenger', 'incident', 'category', 'description'][s - 1]}`)}`);
        }
        return;
      }
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setSubmitErrorMsg('');
    try {
      const payload = {
        idempotency_key: idempotencyKey,
        reporter_name: form.reporter_name.trim(),
        reporter_phone: form.reporter_phone.trim(),
        reporter_email: form.reporter_email.trim() || undefined,
        language_code: form.preferred_language || language,
        is_anonymous: form.is_anonymous,
        district: form.district.trim(),
        town_area: form.town_area.trim(),
        route_number: form.route_number.trim(),
        bus_operator: form.bus_operator || undefined,
        bus_registration: form.bus_registration.trim() || undefined,
        boarding_stop: form.boarding_stop.trim(),
        latitude: form.latitude,
        longitude: form.longitude,
        location_source: form.latitude != null ? form.location_source : 'none',
        location_consent: form.location_consent,
        incident_date: form.incident_date,
        incident_time_only: form.incident_time_only,
        category: form.category,
        description: form.additional_info.trim()
          ? `${form.description.trim()}\n\nAdditional Information: ${form.additional_info.trim()}`
          : form.description.trim(),
        priority: aiPreview?.suggested_priority || 'medium',
        confirmed: form.confirmed,
        ...(initialVoiceOriginal ? { voice_original_transcript: initialVoiceOriginal } : {}),
        ...(translatedDesc || initialVoiceTranslated
          ? { voice_translated_transcript: translatedDesc || initialVoiceTranslated }
          : {}),
        ...(initialVoiceOriginal || translatedDesc || initialVoiceTranslated
          ? { voice_language_code: voiceLocale || initialVoiceLang }
          : {}),
      };

      const res = await complaintService.createComplaint(
        payload,
        evidenceFiles,
        evidenceFiles.length > 0 ? setUploadProgress : null
      );
      if (res?.success && res?.data?.tracking_code) {
        const receiptPayload = {
          ...res.data,
          tracking_code: res.data.tracking_code,
          reporter_name: res.data.reporter_name || (form.is_anonymous ? '' : form.reporter_name.trim()),
          is_anonymous: Boolean(form.is_anonymous),
          category: res.data.category || form.category,
          route_number: res.data.route_number || form.route_number.trim(),
          district: res.data.district || form.district.trim(),
          town_area: res.data.town_area || form.town_area.trim(),
          boarding_stop: res.data.boarding_stop || form.boarding_stop.trim(),
          status: res.data.status || 'submitted',
          created_at: res.data.created_at || new Date().toISOString(),
          department_routing: res.data.department_routing || null,
          receipt_token: res.data.receipt_token || '',
        };
        try {
          if (typeof window !== 'undefined' && window.sessionStorage) {
            window.sessionStorage.setItem(LAST_SUBMITTED_COMPLAINT_KEY, JSON.stringify(receiptPayload));
          }
          if (typeof window !== 'undefined' && window.localStorage) {
            window.localStorage.removeItem(AUTO_DRAFT_STORAGE_KEY);
          }
        } catch {
          // ignore storage quota errors
        }
        revokeItemUrls(evidenceFiles);
        setSubmitErrorMsg('');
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
      } else {
        throw new Error(res?.message || 'Complaint confirmation failed: tracking ID missing from server response.');
      }
    } catch (err) {
      const friendlyMsg = translateApiError(err, t);
      setSubmitErrorMsg(friendlyMsg);
      showToast({
        variant: 'danger',
        title: t('complaints.toastSubmitErrTitle'),
        message: friendlyMsg,
      });
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
      setUploadProgress(null);
    }
  };

  const handleEditComplaint = () => {
    setShowCancelConfirm(false);
    setSubmitErrorMsg('');
    const target = invalidStepTarget || 1;
    setInvalidStepTarget(null);
    setCurrentStep(target);
  };

  const handleDiscardAndCancel = () => {
    setShowCancelConfirm(false);
    setSubmitErrorMsg('');
    setInvalidStepTarget(null);
    setIdempotencyKey(generateIdempotencyKey());
    setCurrentStep(1);
    setHighestVisitedStep(1);
    revokeItemUrls(evidenceFiles);
    setEvidenceFiles([]);
    setAiPreview(null);
    setTranslatedDesc('');
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.removeItem(AUTO_DRAFT_STORAGE_KEY);
      }
    } catch {
      // ignore storage errors
    }
    if (isAuthenticated) {
      complaintService.clearDraft().catch(() => {});
    }
    navigate('/');
  };

  const stepsMeta = [
    { num: 1, title: t('complaints.wizard.steps.passenger') },
    { num: 2, title: t('complaints.wizard.steps.incident') },
    { num: 3, title: t('complaints.wizard.steps.category') },
    { num: 4, title: t('complaints.wizard.steps.description') },
    { num: 5, title: t('complaints.wizard.steps.evidence') },
    { num: 6, title: t('complaints.wizard.steps.review') },
  ];

  return (
    <div className="container wizard-shell stack-lg">
      <PageHeader
        eyebrow={t('complaints.eyebrow')}
        title={t('complaints.title')}
        subtitle={t('complaints.subtitle')}
        actions={
          isAuthenticated ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              leftIcon={<Bookmark size={16} />}
              onClick={handleSaveDraft}
              loading={savingDraft}
            >
              {t('complaints.wizard.saveDraftBtn')}
            </Button>
          ) : null
        }
      />

      {draftRestored && (
        <Alert variant="info" title={t('complaints.wizard.draftRestoredTitle')}>
          {t('complaints.wizard.draftRestoredBody')}
        </Alert>
      )}

      {/* Multi-Step Progress Indicator */}
      <nav aria-label={t('complaints.wizard.progressLabel')}>
        <ol className="wizard-stepper">
          {stepsMeta.map((step) => {
            const isActive = currentStep === step.num;
            const isDone = step.num < currentStep;
            const canClick = step.num <= highestVisitedStep;
            return (
              <li key={step.num}>
                <button
                  type="button"
                  disabled={!canClick}
                  aria-current={isActive ? 'step' : undefined}
                  onClick={() => goToStep(step.num)}
                  className={`wizard-step-pill ${
                    isActive ? 'wizard-step-pill--active' : isDone ? 'wizard-step-pill--done' : ''
                  }`}
                >
                  <span className="wizard-step-num" aria-hidden="true">
                    {isDone ? <Check size={14} /> : step.num}
                  </span>
                  <span>{step.title}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      <form onSubmit={handleFinalSubmit} noValidate>
        <Card
          title={`${t('complaints.wizard.stepPrefix', { step: currentStep, total: TOTAL_STEPS })} — ${
            stepsMeta[currentStep - 1].title
          }`}
        >
          <div className="stack-md">
            {/* Centralized AI Voice Assistant Banner (Zero Per-Field Mic Buttons) */}
            <div className="fv-toolbar-banner" role="region" aria-label={t('voiceAssistant.panelTitle')}>
              <div className="stack-xs" style={{ gap: '0.2rem' }}>
                <strong style={{ fontSize: '0.9rem', color: '#14532d' }}>
                  {language === 'ta'
                    ? 'AI குரல் புகார் உதவியாளர் மூலம் படிவத்தை நிரப்பலாம்'
                    : 'Fill this form conversationally with the AI Voice Complaint Assistant'}
                </strong>
                <span style={{ fontSize: '0.8rem', color: 'var(--color-ink-secondary)' }}>
                  {language === 'ta'
                    ? 'அல்லது கீழே உள்ள சாதாரண உள்ளீட்டுப் பெட்டிகளில் கைமுறையாகத் தட்டச்சு செய்யவும்.'
                    : 'Voice answers automatically populate the fields below, or you can type and edit manually anytime.'}
                </span>
              </div>
              <Button type="button" size="sm" variant="secondary" onClick={openAssistant}>
                {t('voiceAssistant.fabLabel')}
              </Button>
            </div>

            {/* STEP 1: PASSENGER INFORMATION */}
            {currentStep === 1 && (
              <div className="stack-md">
                <Input
                  label={t('auth.fullNameLabel')}
                  name="reporter_name"
                  value={form.reporter_name}
                  onChange={handleFieldChange('reporter_name')}
                  placeholder={t('auth.fullNamePlaceholder')}
                  error={errorKeys.reporter_name ? t(errorKeys.reporter_name) : ''}
                  required={!form.is_anonymous}
                />
                <Input
                  label={t('auth.phoneRequiredLabel')}
                  name="reporter_phone"
                  type="tel"
                  value={form.reporter_phone}
                  onChange={handleFieldChange('reporter_phone')}
                  placeholder={t('auth.phonePlaceholder')}
                  error={errorKeys.reporter_phone ? t(errorKeys.reporter_phone) : ''}
                  required={!form.is_anonymous}
                />
                <Input
                  label={t('auth.emailOptionalLabel')}
                  name="reporter_email"
                  type="email"
                  value={form.reporter_email}
                  onChange={handleFieldChange('reporter_email')}
                  placeholder={t('auth.emailPlaceholder')}
                  error={errorKeys.reporter_email ? t(errorKeys.reporter_email) : ''}
                />
                <Dropdown
                  label={t('auth.preferredLangLabel')}
                  name="preferred_language"
                  value={form.preferred_language}
                  onChange={handleFieldChange('preferred_language')}
                  options={[
                    { value: 'en', label: t('common.english') },
                    { value: 'ta', label: t('common.tamil') },
                  ]}
                  required
                />
                <label className="cluster" style={{ fontSize: 'var(--text-sm)', fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={form.is_anonymous}
                    onChange={handleFieldChange('is_anonymous')}
                  />
                  <span>{t('complaints.anonymousLabel')}</span>
                </label>
              </div>
            )}

            {/* STEP 2: INCIDENT DETAILS & LOCATION */}
            {currentStep === 2 && (
              <div className="stack-lg">
                <LocationSelector
                  district={form.district}
                  townArea={form.town_area}
                  boardingStop={form.boarding_stop}
                  latitude={form.latitude}
                  longitude={form.longitude}
                  locationSource={form.location_source}
                  locationConsent={form.location_consent}
                  onDistrictsLoaded={setAvailableDistricts}
                  searchQueryOverride={locationSearchQuery}
                  onSearchQueryChange={setLocationSearchQuery}
                  errors={{
                    district: errorKeys.district ? t(errorKeys.district) : '',
                    town_area: errorKeys.town_area ? t(errorKeys.town_area) : '',
                    boarding_stop: errorKeys.boarding_stop ? t(errorKeys.boarding_stop) : '',
                  }}
                  onChangeField={handleFieldChange}
                  onSelectCoordinates={(loc) => {
                    setForm((prev) => ({
                      ...prev,
                      latitude: loc.latitude,
                      longitude: loc.longitude,
                      location_source: loc.location_source || 'manual',
                      location_consent: loc.location_consent ?? true,
                      district: loc.district || prev.district,
                      town_area: loc.town_area || prev.town_area,
                      boarding_stop: loc.boarding_stop || prev.boarding_stop,
                    }));
                    setErrorKeys((prev) => ({
                      ...prev,
                      district: '',
                      town_area: '',
                      boarding_stop: '',
                    }));
                  }}
                  onClearCoordinates={() => {
                    setForm((prev) => ({
                      ...prev,
                      latitude: null,
                      longitude: null,
                      location_source: 'manual',
                    }));
                  }}
                />

                <div className="grid-2">
                  <Input
                    label={t('complaints.routeLabel')}
                    name="route_number"
                    value={form.route_number}
                    onChange={handleFieldChange('route_number')}
                    placeholder={t('complaints.routePlaceholder')}
                    error={errorKeys.route_number ? t(errorKeys.route_number) : ''}
                    required
                  />
                  <Input
                    label={t('complaints.regLabel')}
                    name="bus_registration"
                    value={form.bus_registration}
                    onChange={handleFieldChange('bus_registration')}
                    placeholder={t('complaints.regPlaceholder')}
                  />
                </div>

                <Dropdown
                  label={t('grievance.busOperatorLabel')}
                  name="bus_operator"
                  value={form.bus_operator}
                  onChange={handleFieldChange('bus_operator')}
                  options={[
                    { value: '', label: t('grievance.busOperatorOptions.unspecified') },
                    { value: 'MTC Chennai', label: t('grievance.busOperatorOptions.mtc') },
                    { value: 'TNSTC', label: t('grievance.busOperatorOptions.tnstc') },
                    { value: 'SETC', label: t('grievance.busOperatorOptions.setc') },
                    { value: 'Private Operator', label: t('grievance.busOperatorOptions.private') },
                  ]}
                />

                <div className="grid-2">
                  <Input
                    label={t('complaints.wizard.incidentDateLabel')}
                    name="incident_date"
                    type="date"
                    value={form.incident_date}
                    onChange={handleFieldChange('incident_date')}
                    error={errorKeys.incident_date ? t(errorKeys.incident_date) : ''}
                    required
                  />
                  <Input
                    label={t('complaints.wizard.incidentTimeLabel')}
                    name="incident_time_only"
                    type="time"
                    value={form.incident_time_only}
                    onChange={handleFieldChange('incident_time_only')}
                    error={errorKeys.incident_time_only ? t(errorKeys.incident_time_only) : ''}
                    required
                  />
                </div>
              </div>
            )}

            {/* STEP 3: COMPLAINT CATEGORY */}
            {currentStep === 3 && (
              <div className="stack-md">
                <div style={{ fontSize: '0.9rem', fontWeight: 700, color: 'var(--color-ink)' }}>
                  {t('complaints.categoryLabel')}
                </div>
                <div className="wizard-category-list" role="radiogroup" aria-label={t('complaints.categoryLabel')}>
                  {COMPLAINT_CATEGORY_IDS.map((catId) => {
                    const selected = form.category === catId;
                    return (
                      <label
                        key={catId}
                        className={`wizard-category-card ${selected ? 'wizard-category-card--selected' : ''}`}
                      >
                        <input
                          type="radio"
                          name="category"
                          value={catId}
                          checked={selected}
                          onChange={handleFieldChange('category')}
                        />
                        <div className="stack-sm" style={{ gap: '4px' }}>
                          <strong>{t(`categories.${catId}.title`)}</strong>
                          <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ink-secondary)' }}>
                            {t(`categories.${catId}.desc`)}
                          </span>
                        </div>
                      </label>
                    );
                  })}
                </div>
                {errorKeys.category && (
                  <p className="ui-field__error" role="alert">
                    {t(errorKeys.category)}
                  </p>
                )}
              </div>
            )}

            {/* STEP 4: INCIDENT DESCRIPTION & VOICE INPUT */}
            {currentStep === 4 && (
              <div className="stack-md">
                <div className="cluster">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    leftIcon={<Sparkles size={16} />}
                    onClick={handlePolishDescription}
                  >
                    {language === 'ta' ? 'AI இலக்கண திருத்தம்' : 'AI Grammar Polish'}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    leftIcon={<Languages size={16} />}
                    onClick={handleTranslateTamilDescription}
                    loading={translatingDesc}
                  >
                    {t('voiceAssistant.translateEnBtn')}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    leftIcon={<Sparkles size={16} />}
                    onClick={handleAiTriagePreview}
                  >
                    {t('complaints.aiPreviewBtn')}
                  </Button>
                </div>

                <Input
                  label={t('complaints.descLabel')}
                  name="description"
                  multiline
                  rows={6}
                  placeholder={t('complaints.descPlaceholder')}
                  value={form.description}
                  onChange={handleFieldChange('description')}
                  error={errorKeys.description ? t(errorKeys.description) : ''}
                  required
                />

                {translatedDesc && (
                  <Input
                    label={t('voiceAssistant.translatedTranscriptLabel')}
                    name="translated_description"
                    multiline
                    rows={3}
                    value={translatedDesc}
                    onChange={(e) => setTranslatedDesc(e.target.value)}
                  />
                )}

                <Input
                  label={language === 'ta' ? 'கூடுதல் தகவல்கள் (விருப்பத்தேர்வு)' : 'Additional Information (Optional)'}
                  name="additional_info"
                  multiline
                  rows={3}
                  placeholder={
                    language === 'ta'
                      ? 'பேருந்து நிறம், நடத்துநர் விவரம் அல்லது பிற குறிப்புகள்...'
                      : 'Any bus colour, conductor details, or extra notes...'
                  }
                  value={form.additional_info}
                  onChange={handleFieldChange('additional_info')}
                />

                {aiPreview && (
                  <Alert variant="info" title={t('complaints.aiCardTitle')}>
                    <div className="stack-sm">
                      <div className="cluster">
                        <span>
                          <strong>{t('complaints.suggestedCategory')}</strong>{' '}
                          {t(`categories.${aiPreview.suggested_category}.title`, {}, aiPreview.suggested_category)}
                        </span>
                        <StatusBadge status={aiPreview.suggested_priority} />
                        <span>
                          {t('complaints.confidence')} {Math.round(aiPreview.confidence_score * 100)}%
                        </span>
                      </div>
                      {aiPreview.summary && (
                        <p style={{ margin: 0, fontSize: 'var(--text-xs)' }}>{aiPreview.summary}</p>
                      )}
                      {Array.isArray(aiPreview.extracted_keywords) && aiPreview.extracted_keywords.length > 0 && (
                        <div className="cluster" style={{ gap: '0.35rem' }}>
                          {aiPreview.extracted_keywords.map((kw) => (
                            <span
                              key={kw}
                              style={{
                                fontSize: '0.72rem',
                                padding: '0.15rem 0.5rem',
                                borderRadius: '999px',
                                backgroundColor: 'rgba(27, 94, 58, 0.12)',
                                fontWeight: 600,
                              }}
                            >
                              {kw}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="cluster">
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          onClick={() =>
                            setForm((prev) => ({
                              ...prev,
                              category: aiPreview.suggested_category || prev.category,
                              priority: aiPreview.suggested_priority || prev.priority,
                            }))
                          }
                        >
                          {t('aiReview.applySuggestedBtn')}
                        </Button>
                      </div>
                      <p style={{ margin: 0, fontSize: '0.72rem', color: 'var(--color-ink-muted)' }}>
                        {t('aiReview.safeguardNotice')}
                      </p>
                    </div>
                  </Alert>
                )}
              </div>
            )}

            {/* STEP 5: EVIDENCE (PHOTOS, VIDEOS, AUDIO) */}
            {currentStep === 5 && (
              <EvidenceUploadPanel
                files={evidenceFiles}
                onAddFiles={handleAddEvidenceFiles}
                onRemoveFile={removeEvidenceFile}
                errorKey={errorKeys.evidence}
                errorParams={evidenceErrorParams}
                onSetError={(key, params) => {
                  setErrorKeys((prev) => ({ ...prev, evidence: key }));
                  setEvidenceErrorParams(params || {});
                }}
                uploadProgress={uploadProgress}
                uploading={submitting}
              />
            )}

            {/* STEP 6: REVIEW AND SUBMIT */}
            {currentStep === 6 && (
              <div className="stack-md">
                <div className="cluster">
                  <Button
                    type="button"
                    variant={speakingSummary ? 'danger' : 'secondary'}
                    size="sm"
                    leftIcon={speakingSummary ? <Square size={15} /> : <Volume2 size={15} />}
                    onClick={handleListenSummary}
                  >
                    {speakingSummary
                      ? language === 'ta'
                        ? 'நிறுத்து'
                        : 'Stop Summary'
                      : language === 'ta'
                      ? 'புகார் சுருக்கத்தைக் கேட்கவும்'
                      : 'Listen to Complaint Summary'}
                  </Button>
                </div>

                <div className="wizard-review-grid">
                  <Card
                    variant="soft"
                    title={t('complaints.wizard.steps.passenger')}
                    headerActions={
                      <Button type="button" variant="outline" size="sm" leftIcon={<Edit3 size={14} />} onClick={() => setCurrentStep(1)}>
                        {t('complaints.wizard.editSection')}
                      </Button>
                    }
                  >
                    <dl className="wizard-review-dl">
                      <div className="wizard-review-row">
                        <dt>{t('auth.fullNameLabel')}</dt>
                        <dd>{form.is_anonymous ? t('complaints.wizard.anonymousValue') : form.reporter_name}</dd>
                      </div>
                      <div className="wizard-review-row">
                        <dt>{t('auth.phoneRequiredLabel')}</dt>
                        <dd>{form.is_anonymous ? '-' : form.reporter_phone}</dd>
                      </div>
                      <div className="wizard-review-row">
                        <dt>{t('auth.emailLabel')}</dt>
                        <dd>{form.reporter_email || '-'}</dd>
                      </div>
                      <div className="wizard-review-row">
                        <dt>{t('auth.preferredLangLabel')}</dt>
                        <dd>{form.preferred_language === 'ta' ? t('common.tamil') : t('common.english')}</dd>
                      </div>
                    </dl>
                  </Card>

                  <Card
                    variant="soft"
                    title={t('complaints.wizard.steps.incident')}
                    headerActions={
                      <Button type="button" variant="outline" size="sm" leftIcon={<Edit3 size={14} />} onClick={() => setCurrentStep(2)}>
                        {t('complaints.wizard.editSection')}
                      </Button>
                    }
                  >
                    <dl className="wizard-review-dl">
                      <div className="wizard-review-row">
                        <dt>{t('passenger.colDistrict')}</dt>
                        <dd>{form.district}</dd>
                      </div>
                      <div className="wizard-review-row">
                        <dt>{t('complaints.wizard.townAreaLabel')}</dt>
                        <dd>{form.town_area}</dd>
                      </div>
                      <div className="wizard-review-row">
                        <dt>{t('complaints.routeLabel')}</dt>
                        <dd>{form.route_number}</dd>
                      </div>
                      <div className="wizard-review-row">
                        <dt>{t('complaints.regLabel')}</dt>
                        <dd>{form.bus_registration || '-'}</dd>
                      </div>
                      <div className="wizard-review-row">
                        <dt>{t('complaints.stopLabel')}</dt>
                        <dd>{form.boarding_stop}</dd>
                      </div>
                      <div className="wizard-review-row">
                        <dt>{t('location.reviewCoordsLabel')}</dt>
                        <dd>
                          {form.latitude != null && form.longitude != null
                            ? `${Number(form.latitude).toFixed(4)}, ${Number(form.longitude).toFixed(4)} (${t(
                                `location.sources.${form.location_source}`
                              )})`
                            : t('location.noPinSelected')}
                        </dd>
                      </div>
                      <div className="wizard-review-row">
                        <dt>{t('passenger.colIncidentDate')}</dt>
                        <dd>{form.incident_date} {form.incident_time_only}</dd>
                      </div>
                    </dl>
                  </Card>
                </div>

                <Card
                  variant="soft"
                  title={t('complaints.wizard.steps.category')}
                  headerActions={
                    <Button type="button" variant="outline" size="sm" leftIcon={<Edit3 size={14} />} onClick={() => setCurrentStep(3)}>
                      {t('complaints.wizard.editSection')}
                    </Button>
                  }
                >
                  <strong>{form.category ? t(`categories.${form.category}.title`) : '-'}</strong>
                </Card>

                <Card
                  variant="soft"
                  title={t('complaints.wizard.steps.description')}
                  headerActions={
                    <Button type="button" variant="outline" size="sm" leftIcon={<Edit3 size={14} />} onClick={() => setCurrentStep(4)}>
                      {t('complaints.wizard.editSection')}
                    </Button>
                  }
                >
                  <p className={language === 'ta' ? 'tamil-text' : ''} style={{ margin: 0 }}>
                    {form.description}
                  </p>
                  {form.additional_info && (
                    <p style={{ margin: '0.5rem 0 0', fontSize: 'var(--text-sm)', color: 'var(--color-ink-secondary)' }}>
                      <strong>{language === 'ta' ? 'கூடுதல் தகவல்கள்:' : 'Additional Information:'}</strong>{' '}
                      {form.additional_info}
                    </p>
                  )}
                </Card>

                <Card
                  variant="soft"
                  title={t('complaints.wizard.steps.evidence')}
                  headerActions={
                    <Button type="button" variant="outline" size="sm" leftIcon={<Edit3 size={14} />} onClick={() => setCurrentStep(5)}>
                      {t('complaints.wizard.editSection')}
                    </Button>
                  }
                >
                  {evidenceFiles.length === 0 ? (
                    <span style={{ fontSize: 'var(--text-sm)', color: 'var(--color-ink-muted)' }}>
                      {t('passenger.details.noEvidenceTitle')}
                    </span>
                  ) : (
                    <span>{evidenceFiles.map((f) => f.name).join(', ')}</span>
                  )}
                </Card>

                <div className="ui-field">
                  <label className="auth-checkbox">
                    <input
                      type="checkbox"
                      checked={form.confirmed}
                      onChange={handleFieldChange('confirmed')}
                      aria-invalid={errorKeys.confirmed ? 'true' : undefined}
                    />
                    <span>{t('complaints.wizard.confirmCheckboxLabel')}</span>
                  </label>
                  {errorKeys.confirmed && (
                    <p className="ui-field__error" role="alert">
                      {t(errorKeys.confirmed)}
                    </p>
                  )}
                </div>

                {submitting && evidenceFiles.length > 0 && (
                  <div className="ev-progress-box">
                    <div className="ev-progress-header">
                      <span>{t('evidence.uploadingLabel')}</span>
                      <span>{Math.min(100, Math.max(0, uploadProgress || 0))}%</span>
                    </div>
                    <div
                      className="ev-progress-track"
                      role="progressbar"
                      aria-label={t('evidence.uploadingLabel')}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.min(100, Math.max(0, uploadProgress || 0))}
                    >
                      <div
                        className="ev-progress-fill"
                        style={{ width: `${Math.min(100, Math.max(0, uploadProgress || 0))}%` }}
                      />
                    </div>
                  </div>
                )}

                {submitting && (
                  <Alert variant="info" title={t('complaints.submittingStatus')} role="status">
                    {t('complaints.submittingStatus')}
                  </Alert>
                )}

                {submitErrorMsg && (
                  <Alert variant="danger" title={t('complaints.toastSubmitErrTitle')} role="alert">
                    <div className="stack-xs">
                      <span>{submitErrorMsg}</span>
                      <span>{t('complaints.wizard.safeRetryHint')}</span>
                    </div>
                  </Alert>
                )}

                {showCancelConfirm && (
                  <Alert variant="warning" title={t('complaints.cancelConfirmTitle')} role="dialog">
                    <div className="stack-sm">
                      <p style={{ margin: 0 }}>{t('complaints.cancelConfirmBody')}</p>
                      <div className="cluster">
                        <Button type="button" variant="danger" size="sm" onClick={handleDiscardAndCancel}>
                          {t('complaints.cancelConfirmYesBtn')}
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setShowCancelConfirm(false)}
                        >
                          {t('complaints.cancelConfirmKeepBtn')}
                        </Button>
                      </div>
                    </div>
                  </Alert>
                )}
              </div>
            )}

            {/* Wizard Navigation Footer */}
            <div className="wizard-nav-bar">
              <div>
                {currentStep > 1 && (
                  <Button
                    type="button"
                    variant="outline"
                    leftIcon={<ArrowLeft size={16} />}
                    onClick={handleBack}
                    disabled={submitting}
                  >
                    {t('complaints.wizard.backBtn')}
                  </Button>
                )}
              </div>

              <div className="cluster" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {currentStep < TOTAL_STEPS ? (
                  <Button type="button" variant="primary" rightIcon={<ArrowRight size={16} />} onClick={handleNext}>
                    {t('complaints.wizard.nextBtn')}
                  </Button>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      leftIcon={<Edit3 size={16} />}
                      onClick={handleEditComplaint}
                      disabled={submitting}
                    >
                      {t('complaints.editComplaintBtn')}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      leftIcon={<X size={16} />}
                      onClick={() => setShowCancelConfirm(true)}
                      disabled={submitting}
                    >
                      {t('complaints.cancelComplaintBtn')}
                    </Button>
                    <Button
                      type="submit"
                      variant="accent"
                      size="lg"
                      leftIcon={<Send size={18} />}
                      loading={submitting}
                      disabled={submitting}
                    >
                      {submitting ? t('complaints.submittingStatus') : t('complaints.submitBtn')}
                    </Button>
                  </>
                )}
              </div>
            </div>
          </div>
        </Card>
      </form>
    </div>
  );
}
