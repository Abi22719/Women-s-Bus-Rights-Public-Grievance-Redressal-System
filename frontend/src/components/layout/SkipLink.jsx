import { useTranslation } from '../../i18n/useTranslation';

export function SkipLink({ targetId = 'main-content' }) {
  const { t } = useTranslation();
  return (
    <a href={`#${targetId}`} className="skip-link">
      {t('common.skipToContent')}
    </a>
  );
}
