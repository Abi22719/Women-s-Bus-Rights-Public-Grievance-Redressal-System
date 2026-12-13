import './Spinner.css';

export function Spinner({ size = 'md', label = 'Loading...' }) {
  return (
    <span className={`ui-spinner-wrap`} role="status" aria-live="polite">
      <span className={`ui-spinner ui-spinner--${size}`} aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}
