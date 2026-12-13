import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import './Alert.css';

const ICON_MAP = {
  info: Info,
  success: CheckCircle2,
  warning: TriangleAlert,
  danger: AlertCircle,
};

export function Alert({
  variant = 'info',
  title,
  children,
  onClose = null,
  isToast = false,
  className = '',
}) {
  const { t } = useTranslation();
  const Icon = ICON_MAP[variant] || Info;
  const role = variant === 'danger' || variant === 'warning' ? 'alert' : 'status';

  return (
    <div
      className={`ui-alert ui-alert--${variant} ${isToast ? 'ui-alert--toast' : ''} ${className}`}
      role={role}
    >
      <Icon className="ui-alert__icon" size={20} aria-hidden="true" />
      <div className="ui-alert__content">
        {title && <p className="ui-alert__title">{title}</p>}
        {children && <div className="ui-alert__message">{children}</div>}
      </div>
      {onClose && (
        <button
          type="button"
          className="ui-alert__close"
          onClick={onClose}
          aria-label={t('common.dismissNotification')}
        >
          <X size={16} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
