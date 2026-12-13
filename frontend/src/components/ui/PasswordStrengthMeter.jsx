import { CheckCircle2, Circle } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import './PasswordStrengthMeter.css';

export function evaluatePasswordStrength(password = '') {
  const checks = {
    length: password.length >= 8,
    lower: /[a-z]/.test(password),
    upper: /[A-Z]/.test(password),
    digit: /\d/.test(password),
    special: /[^A-Za-z0-9]/.test(password),
  };

  const score = Object.values(checks).filter(Boolean).length;
  let level = 'weak';
  if (score === 5) level = 'strong';
  else if (score >= 4) level = 'good';
  else if (score >= 3) level = 'fair';

  return { checks, score, level };
}

export function PasswordStrengthMeter({ password }) {
  const { t } = useTranslation();
  const { checks, score, level } = evaluatePasswordStrength(password);

  if (!password) return null;

  const pct = Math.max(18, Math.round((score / 5) * 100));

  return (
    <div className="pw-meter" aria-live="polite">
      <div className="pw-meter__header">
        <span>{t('auth.strengthLabel')}</span>
        <strong className={`pw-meter__badge pw-meter__badge--${level}`}>
          {t(`auth.strengthLevels.${level}`)}
        </strong>
      </div>

      <div className="pw-meter__track" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={`pw-meter__fill pw-meter__fill--${level}`} style={{ width: `${pct}%` }} />
      </div>

      <ul className="pw-meter__rules">
        <li className={checks.length ? 'pw-rule--ok' : ''}>
          {checks.length ? <CheckCircle2 size={14} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
          <span>{t('auth.pwRules.length')}</span>
        </li>
        <li className={checks.upper && checks.lower ? 'pw-rule--ok' : ''}>
          {checks.upper && checks.lower ? <CheckCircle2 size={14} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
          <span>{t('auth.pwRules.case')}</span>
        </li>
        <li className={checks.digit ? 'pw-rule--ok' : ''}>
          {checks.digit ? <CheckCircle2 size={14} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
          <span>{t('auth.pwRules.digit')}</span>
        </li>
        <li className={checks.special ? 'pw-rule--ok' : ''}>
          {checks.special ? <CheckCircle2 size={14} aria-hidden="true" /> : <Circle size={14} aria-hidden="true" />}
          <span>{t('auth.pwRules.special')}</span>
        </li>
      </ul>
    </div>
  );
}
