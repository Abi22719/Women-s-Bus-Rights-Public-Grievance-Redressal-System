import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

const AccessibilityContext = createContext(null);

const STORAGE_KEY = 'wbr_accessibility_prefs';
const LANGUAGE_STORAGE_KEY = 'wbr_language';

function loadInitialPrefs() {
  let savedLang = null;
  try {
    savedLang = localStorage.getItem(LANGUAGE_STORAGE_KEY);
  } catch {
    // Ignore storage read errors
  }

  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      return {
        highContrast: false,
        textScale: 'normal',
        reducedMotion: false,
        ...parsed,
        language:
          savedLang === 'en' || savedLang === 'ta'
            ? savedLang
            : parsed.language === 'ta'
              ? 'ta'
              : 'en',
      };
    }
  } catch {
    // Ignore storage read errors in restricted environments
  }
  return {
    language: savedLang === 'ta' ? 'ta' : 'en',
    highContrast: false,
    textScale: 'normal',
    reducedMotion: false,
  };
}

export function AccessibilityProvider({ children }) {
  const [prefs, setPrefs] = useState(loadInitialPrefs);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [politeAnnouncement, setPoliteAnnouncement] = useState('');
  const [assertiveAnnouncement, setAssertiveAnnouncement] = useState('');

  useEffect(() => {
    const root = document.documentElement;
    root.lang = prefs.language === 'ta' ? 'ta' : 'en';
    root.setAttribute('data-contrast', prefs.highContrast ? 'high' : 'standard');
    root.setAttribute('data-text-scale', prefs.textScale);
    root.setAttribute('data-reduced-motion', prefs.reducedMotion ? 'true' : 'false');

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
      localStorage.setItem(LANGUAGE_STORAGE_KEY, prefs.language);
    } catch {
      // Ignore storage write errors
    }
  }, [prefs]);

  useEffect(() => {
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const announce = useCallback((message, politeness = 'polite') => {
    const text = String(message || '').trim();
    if (!text) return;
    if (politeness === 'assertive') {
      setAssertiveAnnouncement('');
      setTimeout(() => setAssertiveAnnouncement(text), 10);
    } else {
      setPoliteAnnouncement('');
      setTimeout(() => setPoliteAnnouncement(text), 10);
    }
  }, []);

  const setLanguage = useCallback((language) => {
    setPrefs((prev) => ({ ...prev, language: language === 'ta' ? 'ta' : 'en' }));
  }, []);

  const toggleLanguage = useCallback(() => {
    setPrefs((prev) => ({ ...prev, language: prev.language === 'en' ? 'ta' : 'en' }));
  }, []);

  const toggleHighContrast = useCallback(() => {
    setPrefs((prev) => ({ ...prev, highContrast: !prev.highContrast }));
  }, []);

  const setTextScale = useCallback((textScale) => {
    setPrefs((prev) => ({ ...prev, textScale }));
  }, []);

  const toggleReducedMotion = useCallback(() => {
    setPrefs((prev) => ({ ...prev, reducedMotion: !prev.reducedMotion }));
  }, []);

  const stopSpeaking = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsSpeaking(false);
  }, []);

  const speakText = useCallback(
    (text) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) {
        return false;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = prefs.language === 'ta' ? 'ta-IN' : 'en-IN';
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);
      setIsSpeaking(true);
      window.speechSynthesis.speak(utterance);
      return true;
    },
    [prefs.language]
  );

  const value = useMemo(
    () => ({
      ...prefs,
      isTamil: prefs.language === 'ta',
      isSpeaking,
      setLanguage,
      toggleLanguage,
      toggleHighContrast,
      setTextScale,
      toggleReducedMotion,
      speakText,
      stopSpeaking,
      announce,
    }),
    [
      prefs,
      isSpeaking,
      setLanguage,
      toggleLanguage,
      toggleHighContrast,
      setTextScale,
      toggleReducedMotion,
      speakText,
      stopSpeaking,
      announce,
    ]
  );

  return (
    <AccessibilityContext.Provider value={value}>
      {children}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {politeAnnouncement}
      </div>
      <div
        className="sr-only"
        role={assertiveAnnouncement ? 'alert' : undefined}
        aria-live="assertive"
        aria-atomic="true"
      >
        {assertiveAnnouncement}
      </div>
    </AccessibilityContext.Provider>
  );
}

export function useAccessibility() {
  const ctx = useContext(AccessibilityContext);
  if (!ctx) {
    throw new Error('useAccessibility must be used within an AccessibilityProvider');
  }
  return ctx;
}
