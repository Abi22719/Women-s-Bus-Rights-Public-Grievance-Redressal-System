import { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { Input } from './Input';

export function PasswordInput({
  label,
  value,
  onChange,
  error,
  helperText,
  required = false,
  ...props
}) {
  const [visible, setVisible] = useState(false);
  const { t } = useTranslation();

  return (
    <Input
      type={visible ? 'text' : 'password'}
      label={label}
      value={value}
      onChange={onChange}
      error={error}
      helperText={helperText}
      required={required}
      rightAdornment={
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? t('auth.hidePassword') : t('auth.showPassword')}
          aria-pressed={visible}
          style={{
            border: 'none',
            background: 'transparent',
            padding: '6px',
            display: 'inline-flex',
            alignItems: 'center',
            cursor: 'pointer',
            color: 'var(--color-ink-secondary)',
            borderRadius: 'var(--radius-sm)',
          }}
        >
          {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
        </button>
      }
      {...props}
    />
  );
}
