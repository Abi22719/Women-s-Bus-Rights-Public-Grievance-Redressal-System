export function translateApiError(error, t) {
  if (!error) return t('errors.genericMessage');
  if (error.code === 'DATABASE_ERROR') {
    const category = error.details?.category;
    if (category) {
      const catKey = `errors.${category}`;
      const translatedCat = t(catKey);
      if (translatedCat && translatedCat !== catKey) {
        return translatedCat;
      }
    }
    if (error.message && !/database unavailable/i.test(error.message)) {
      return error.message;
    }
  }
  const detailCode = Array.isArray(error.details) ? error.details[0]?.code : error.details?.code;
  if (detailCode) {
    const detailKey = `errors.${detailCode}`;
    const translatedDetail = t(detailKey);
    if (translatedDetail && translatedDetail !== detailKey) {
      return translatedDetail;
    }
  }
  if (error.code) {
    const key = `errors.${error.code}`;
    const translated = t(key);
    if (translated && translated !== key) {
      return translated;
    }
  }
  return error.message || t('errors.genericMessage');
}
