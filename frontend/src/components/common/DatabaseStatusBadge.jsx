import { useEffect, useState } from 'react';
import { CheckCircle2, Database, AlertTriangle } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { authService } from '../../services/authService';

export function DatabaseStatusBadge() {
  const { t } = useTranslation();
  const [state, setState] = useState({ status: 'checking', info: null, message: '' });

  useEffect(() => {
    let active = true;
    authService.getDatabaseHealth().then((res) => {
      if (!active) return;
      const data = res?.data;
      if (res?.ok && data?.connected === true && data?.available === true && data?.status === 'connected') {
        setState({ status: 'connected', info: data, message: '' });
      } else if (data?.connected === false || (res?.status && res.status >= 400)) {
        const errCode = data?.error?.code;
        const translated = errCode ? t(`errors.${errCode}`) : '';
        const detail =
          translated && translated !== `errors.${errCode}`
            ? translated
            : data?.error?.message || res?.message || t('errors.DATABASE_ERROR');
        setState({ status: 'disconnected', info: data || null, message: detail });
      } else {
        setState({ status: 'idle', info: null, message: '' });
      }
    });
    return () => {
      active = false;
    };
  }, [t]);

  if (state.status === 'idle') return null;

  if (state.status === 'checking') {
    return (
      <div className="auth-db-status auth-db-status--checking" role="status">
        <Database size={14} aria-hidden="true" />
        <span>{t('errors.DB_STATUS_CHECKING')}</span>
      </div>
    );
  }

  if (state.status === 'connected') {
    return (
      <div className="auth-db-status auth-db-status--connected" role="status">
        <CheckCircle2 size={14} aria-hidden="true" />
        <span>{t('errors.DB_STATUS_CONNECTED', { type: state.info?.database_type || 'MySQL' })}</span>
      </div>
    );
  }

  return (
    <div className="auth-db-status auth-db-status--disconnected" role="alert">
      <AlertTriangle size={14} aria-hidden="true" />
      <span>
        <strong>{t('errors.DB_STATUS_DISCONNECTED')}:</strong> {state.message}
      </span>
    </div>
  );
}
