import { Link } from 'react-router-dom';
import { Button } from '../ui/Button';

export function EmptyStateIllustration({
  title,
  description,
  actionLabel = null,
  actionTo = null,
  onAction = null,
}) {
  return (
    <div
      style={{
        backgroundColor: 'var(--color-surface)',
        border: '1.5px dashed var(--color-border-strong)',
        borderRadius: 'var(--radius-xl)',
        padding: 'var(--space-8) var(--space-5)',
        textAlign: 'center',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 'var(--space-4)',
      }}
    >
      <svg
        width="120"
        height="92"
        viewBox="0 0 120 92"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-hidden="true"
      >
        <rect x="10" y="16" width="100" height="62" rx="14" fill="#E6F3EC" stroke="#A7D5BC" strokeWidth="2" />
        <rect x="24" y="30" width="52" height="24" rx="6" fill="#FFFFFF" stroke="#1B5E3A" strokeWidth="2" />
        <circle cx="38" cy="59" r="5" fill="#1B5E3A" />
        <circle cx="64" cy="59" r="5" fill="#1B5E3A" />
        <rect x="30" y="36" width="16" height="9" rx="2" fill="#E6F3EC" />
        <rect x="50" y="36" width="18" height="9" rx="2" fill="#E6F3EC" />
        <circle cx="90" cy="30" r="12" fill="#FEF3E2" stroke="#C25E0E" strokeWidth="2" />
        <path d="M90 24V31M90 35H90.01" stroke="#C25E0E" strokeWidth="2.2" strokeLinecap="round" />
      </svg>

      <div style={{ maxWidth: '420px' }}>
        <h3 style={{ margin: '0 0 var(--space-2)', fontSize: 'var(--text-xl)' }}>{title}</h3>
        <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-ink-muted)' }}>
          {description}
        </p>
      </div>

      {actionLabel && actionTo && (
        <Link to={actionTo} style={{ textDecoration: 'none' }}>
          <Button variant="primary" size="md">
            {actionLabel}
          </Button>
        </Link>
      )}
      {actionLabel && onAction && !actionTo && (
        <Button variant="primary" size="md" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
