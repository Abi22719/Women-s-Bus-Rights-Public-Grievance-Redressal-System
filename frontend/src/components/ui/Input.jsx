import { useId } from 'react';
import './Input.css';

export function Input({
  label,
  id,
  name,
  type = 'text',
  helperText,
  error,
  required = false,
  multiline = false,
  rows = 4,
  leftAdornment = null,
  rightAdornment = null,
  className = '',
  ...props
}) {
  const generatedId = useId();
  const fieldId = id || generatedId;
  const helperId = `${fieldId}-helper`;
  const errorId = `${fieldId}-error`;

  const describedBy = [error ? errorId : null, helperText ? helperId : null]
    .filter(Boolean)
    .join(' ');

  const Control = multiline ? 'textarea' : 'input';

  return (
    <div className={`ui-field ${error ? 'ui-field--error' : ''} ${className}`}>
      {label && (
        <label htmlFor={fieldId} className="ui-field__label">
          <span>{label}</span>
          {required && (
            <span className="ui-field__required" aria-hidden="true">
              *
            </span>
          )}
        </label>
      )}

      <div className={`ui-input-wrap ${multiline ? 'ui-input-wrap--textarea' : ''}`}>
        {leftAdornment && <span className="ui-input__adornment">{leftAdornment}</span>}
        <Control
          id={fieldId}
          name={name}
          type={multiline ? undefined : type}
          rows={multiline ? rows : undefined}
          required={required}
          aria-required={required || undefined}
          aria-invalid={error ? 'true' : undefined}
          aria-describedby={describedBy || undefined}
          className="ui-input__control"
          {...props}
        />
        {rightAdornment && <span className="ui-input__adornment">{rightAdornment}</span>}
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
