import { useId } from 'react';
import { ChevronDown } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import './Dropdown.css';

export function Dropdown({
  label,
  id,
  name,
  options = [],
  value,
  onChange,
  placeholder,
  helperText,
  error,
  required = false,
  disabled = false,
  className = '',
  ...props
}) {
  const { t } = useTranslation();
  const resolvedPlaceholder = placeholder !== undefined ? placeholder : t('common.selectOption');
  const generatedId = useId();
  const selectId = id || generatedId;
  const helperId = `${selectId}-helper`;
  const errorId = `${selectId}-error`;

  const describedBy = [error ? errorId : null, helperText ? helperId : null]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={`ui-field ${error ? 'ui-field--error' : ''} ${className}`}>
      {label && (
        <label htmlFor={selectId} className="ui-field__label">
          <span>{label}</span>
          {required && (
            <span className="ui-field__required" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}

      <div className="ui-select-wrap">
        <select
          id={selectId}
          name={name}
          value={value}
          onChange={onChange}
          required={required}
          disabled={disabled}
          aria-required={required || undefined}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy || undefined}
          className="ui-select__control"
          {...props}
        >
          {resolvedPlaceholder && <option value="">{resolvedPlaceholder}</option>}
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown className="ui-select__chevron" size={18} aria-hidden="true" />
      </div>

      {helperText && !error && (
        <p id={helperId} className="ui-field__helper">
          {helperText}
        </p>
      )}

      {error && (
        <p id={errorId} className="ui-field__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
