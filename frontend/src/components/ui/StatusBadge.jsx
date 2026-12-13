import { useTranslation } from '../../i18n/useTranslation';
import './StatusBadge.css';

const STATUS_TONE_MAP = {
  submitted: 'info',
  received: 'info',
  under_review: 'warning',
  assigned: 'accent',
  investigation: 'accent',
  action_taken: 'primary',
  resolved: 'success',
  closed: 'success',
  rejected: 'danger',
  urgent: 'danger',
  low: 'neutral',
  medium: 'warning',
  high: 'accent',
  critical: 'danger',
};

export function StatusBadge({ status, label, tone, className = '' }) {
  const { t } = useTranslation();
  const key = String(status || '').toLowerCase();
  const resolvedTone = tone || STATUS_TONE_MAP[key] || 'neutral';
  const translated = key && key in STATUS_TONE_MAP ? t(`statuses.${key}`) : status || t('statuses.unknown');
  const resolvedLabel = label || translated;

  return (
    <span className={`ui-badge ui-badge--${resolvedTone} ${className}`}>
      <span className="ui-badge__dot" aria-hidden="true" />
      <span>{resolvedLabel}</span>
    </span>
  );
}
