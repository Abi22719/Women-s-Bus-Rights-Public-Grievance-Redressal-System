import { createContext, useCallback, useContext, useMemo, useState } from 'react';

const VoiceAssistantContext = createContext(null);

export function VoiceAssistantProvider({ children }) {
  const [isOpen, setIsOpen] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState({
    reporter_name: '',
    is_anonymous: false,
    district: '',
    route_number: '',
    boarding_stop: '',
    incident_date: new Date().toISOString().slice(0, 10),
    incident_time_only: '09:00',
    description: '',
    original_transcript: '',
    translated_transcript: '',
    transcript_language_code: 'ta-IN',
    category: '',
    wants_evidence: false,
  });
  const [pendingAudioEvidence, setPendingAudioEvidence] = useState(null);

  const openAssistant = useCallback(() => setIsOpen(true), []);
  const closeAssistant = useCallback(() => setIsOpen(false), []);

  const clearAudioEvidence = useCallback((options = {}) => {
    const keepUrl = Boolean(options?.keepUrl);
    setPendingAudioEvidence((prev) => {
      if (!keepUrl && prev?.previewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(prev.previewUrl);
      }
      return null;
    });
  }, []);

  const consumePendingDraft = useCallback(() => {
    return voiceDraft;
  }, [voiceDraft]);

  const value = useMemo(
    () => ({
      isOpen,
      setIsOpen,
      openAssistant,
      closeAssistant,
      voiceDraft,
      setVoiceDraft,
      pendingAudioEvidence,
      setPendingAudioEvidence,
      clearAudioEvidence,
      consumePendingDraft,
    }),
    [isOpen, openAssistant, closeAssistant, voiceDraft, pendingAudioEvidence, clearAudioEvidence, consumePendingDraft]
  );

  return <VoiceAssistantContext.Provider value={value}>{children}</VoiceAssistantContext.Provider>;
}

export function useVoiceAssistant() {
  const ctx = useContext(VoiceAssistantContext);
  if (!ctx) {
    throw new Error('useVoiceAssistant must be used within VoiceAssistantProvider');
  }
  return ctx;
}
