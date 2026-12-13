export function FormFieldGroup({ legend, description, children }) {
  return (
    <fieldset
      style={{
        border: '1px solid var(--color-border)',
        borderRadius: 'var(--radius-lg)',
        padding: 'var(--space-5)',
        margin: 0,
        backgroundColor: 'var(--color-surface)',
      }}
    >
      {legend && (
        <legend
          style={{
            paddingInline: 'var(--space-2)',
            fontWeight: 700,
            fontSize: 'var(--text-base)',
            color: 'var(--color-primary)',
          }}
        >
          {legend}
        </legend>
      )}
      {description && (
        <p style={{ marginTop: 0, fontSize: 'var(--text-sm)', color: 'var(--color-ink-muted)' }}>
          {description}
        </p>
      )}
      <div className="stack-md">{children}</div>
    </fieldset>
  );
}
