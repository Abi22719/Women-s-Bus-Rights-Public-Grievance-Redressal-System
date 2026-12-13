import { useCallback } from 'react';
import { useAccessibility } from '../context/AccessibilityContext';
import { getTranslationValue, translate } from './index';

export function useTranslation() {
  const { language, isTamil, setLanguage, toggleLanguage } = useAccessibility();

  const t = useCallback(
    (key, params) => translate(language, key, params),
    [language]
  );

  const tData = useCallback(
    (key) => getTranslationValue(language, key),
    [language]
  );

  return {
    language,
    isTamil,
    setLanguage,
    toggleLanguage,
    t,
    tData,
  };
}
