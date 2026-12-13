import { en } from './en';
import { ta } from './ta';

export const SUPPORTED_LANGUAGES = ['en', 'ta'];

export const DICTIONARIES = {
  en,
  ta,
};

function resolveNested(obj, path) {
  if (!obj || !path) return undefined;
  return path.split('.').reduce((acc, part) => (acc && part in acc ? acc[part] : undefined), obj);
}

export function getTranslationValue(language, key) {
  const dict = DICTIONARIES[language] || DICTIONARIES.en;
  const value = resolveNested(dict, key);
  if (value !== undefined) return value;
  return resolveNested(DICTIONARIES.en, key);
}

export function translate(language, key, params = null) {
  const raw = getTranslationValue(language, key);
  if (raw === undefined) return key;
  if (typeof raw !== 'string') return raw;
  if (!params) return raw;

  return raw.replace(/\{\{(\w+)\}\}/g, (_, token) =>
    token in params ? String(params[token]) : `{{${token}}}`
  );
}
