import './StatCard.css';

export function StatCard({
  label,
  value,
  trend = null,
  trendTone = 'primary',
  icon: Icon = null,
  helper = null,
  className = '',
}) {
  return (
    <article className={`ui-stat-card ${className}`}>
      <div className="ui-stat-card__top">
        <span className="ui-stat-card__label">{label}</span>
        {Icon && (
          <span className="ui-stat-card__icon" aria-hidden="true">
            <Icon size={20} />
          </span>
        )}
      </div>
      <div className="ui-stat-card__value">{value}</div>
      {(trend || helper) && (
        <div className="ui-stat-card__bottom">
          {trend && <span className={`ui-stat-card__trend ui-stat-card__trend--${trendTone}`}>{trend}</span>}
          {helper && <span className="ui-stat-card__helper">{helper}</span>}
        </div>
      )}
    </article>
  );
}
