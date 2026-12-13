import './Card.css';

export function Card({
  children,
  title,
  subtitle,
  headerActions = null,
  footer = null,
  variant = 'default',
  padding = 'md',
  className = '',
  ...props
}) {
  const classes = ['ui-card', `ui-card--${variant}`, `ui-card--pad-${padding}`, className]
    .filter(Boolean)
    .join(' ');

  return (
    <section className={classes} {...props}>
      {(title || subtitle || headerActions) && (
        <header className="ui-card__header">
          <div>
            {title && <h3 className="ui-card__title">{title}</h3>}
            {subtitle && <p className="ui-card__subtitle">{subtitle}</p>}
          </div>
          {headerActions && <div className="ui-card__actions">{headerActions}</div>}
        </header>
      )}
      <div className="ui-card__body">{children}</div>
      {footer && <footer className="ui-card__footer">{footer}</footer>}
    </section>
  );
}
