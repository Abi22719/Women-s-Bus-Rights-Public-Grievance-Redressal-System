export function PageHeader({ eyebrow, title, subtitle, actions = null }) {
  return (
    <header
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'flex-end',
        justifyContent: 'space-between',
        gap: 'var(--space-4)',
        marginBottom: 'var(--space-6)',
        paddingBottom: 'var(--space-5)',
        borderBottom: '1.5px solid var(--color-border)',
      }}
    >
      <div style={{ maxWidth: '720px' }}>
        {eyebrow && (
          <p
            style={{
              margin: '0 0 var(--space-1)',
              fontSize: 'var(--text-xs)',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.08em',
              color: 'var(--color-accent)',
            }}
          >
            {eyebrow}
          </p>
        )}
        <h1 style={{ margin: 0 }}>{title}</h1>
        {subtitle && (
          <p style={{ margin: 'var(--space-2) 0 0', fontSize: 'var(--text-lg)' }}>{subtitle}</p>
        )}
      </div>
      {actions && <div className="cluster">{actions}</div>}
    </header>
  );
}
