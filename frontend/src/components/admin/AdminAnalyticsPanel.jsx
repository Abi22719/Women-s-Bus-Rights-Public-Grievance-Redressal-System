import { useState } from 'react';
import { BarChart3, CheckCircle2, MapPin, Route } from 'lucide-react';
import { Button, Card, StatCard } from '../ui';
import { useTranslation } from '../../i18n/useTranslation';
import { RouteAnalyticsDashboard } from '../analytics/RouteAnalyticsDashboard';

function BarChartList({ items, getLabel, getValue, getSubValue, accent = false, emptyText }) {
  if (!items || items.length === 0) {
    return <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-ink-muted)' }}>{emptyText}</p>;
  }
  const maxVal = Math.max(1, ...items.map((x) => Number(getValue(x) || 0)));

  return (
    <div className="adm-chart-list">
      {items.map((item, idx) => {
        const val = Number(getValue(item) || 0);
        const pct = Math.max(4, Math.round((val / maxVal) * 100));
        return (
          <div key={idx} className="adm-chart-row">
            <div className="adm-chart-label">
              <span>{getLabel(item)}</span>
              <span>
                {val}
                {getSubValue ? ` (${getSubValue(item)})` : ''}
              </span>
            </div>
            <div className="adm-chart-track">
              <div
                className={`adm-chart-fill ${accent ? 'adm-chart-fill--accent' : ''}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function AdminAnalyticsPanel({ overview }) {
  const { t } = useTranslation();
  const [showInteractiveMap, setShowInteractiveMap] = useState(false);
  const byMonth = overview?.by_month || [];
  const byCategory = overview?.by_category || [];
  const byDistrict = overview?.by_district || [];
  const byRoute = overview?.by_route || [];
  const resStats = overview?.resolution_stats || {};

  return (
    <div className="stack-lg">
      <div className="grid-4">
        <StatCard
          label={t('admin.analytics.resolutionRate')}
          value={`${resStats.resolution_rate_pct ?? 0}%`}
          icon={CheckCircle2}
        />
        <StatCard
          label={t('admin.analytics.avgResolutionHours')}
          value={`${resStats.avg_resolution_hours ?? 0}h`}
          icon={BarChart3}
          trendTone="accent"
        />
        <StatCard
          label={t('admin.resolvedCases')}
          value={resStats.resolved_count ?? 0}
          icon={CheckCircle2}
        />
        <StatCard
          label={t('statuses.rejected')}
          value={resStats.rejected_count ?? 0}
          icon={MapPin}
          trendTone="danger"
        />
      </div>

      <div className="grid-2">
        <Card
          title={t('admin.analytics.byMonthTitle')}
          headerActions={<BarChart3 size={18} color="var(--color-primary)" aria-hidden="true" />}
        >
          <BarChartList
            items={byMonth}
            getLabel={(x) => x.month}
            getValue={(x) => x.total}
            getSubValue={(x) => `${x.resolved} ${t('admin.analytics.resolvedShort')}`}
            emptyText={t('admin.analytics.noData')}
          />
        </Card>

        <Card
          title={t('admin.analytics.byCategoryTitle')}
          headerActions={<BarChart3 size={18} color="var(--color-primary)" aria-hidden="true" />}
        >
          <BarChartList
            items={byCategory}
            getLabel={(x) => t(`categories.${x.category}.title`)}
            getValue={(x) => x.count}
            accent
            emptyText={t('admin.analytics.noData')}
          />
        </Card>

        <Card
          title={t('admin.analytics.byDistrictTitle')}
          headerActions={<MapPin size={18} color="var(--color-primary)" aria-hidden="true" />}
        >
          <BarChartList
            items={byDistrict.slice(0, 10)}
            getLabel={(x) => x.district}
            getValue={(x) => x.count}
            getSubValue={(x) => `${x.resolved_count} ${t('admin.analytics.resolvedShort')}`}
            emptyText={t('admin.analytics.noData')}
          />
        </Card>

        <Card
          title={t('admin.analytics.byRouteTitle')}
          headerActions={<Route size={18} color="var(--color-primary)" aria-hidden="true" />}
        >
          <BarChartList
            items={byRoute.slice(0, 10)}
            getLabel={(x) => `${t('complaints.routeLabel')} ${x.route_number}`}
            getValue={(x) => x.count}
            getSubValue={(x) => `${x.resolved_count} ${t('admin.analytics.resolvedShort')}`}
            accent
            emptyText={t('admin.analytics.noData')}
          />
        </Card>
      </div>

      <Card
        title={t('analyticsPage.title')}
        subtitle={t('analyticsPage.subtitle')}
        headerActions={
          <Button
            type="button"
            size="sm"
            variant="secondary"
            onClick={() => setShowInteractiveMap((prev) => !prev)}
          >
            <MapPin size={15} aria-hidden="true" />
            <span>
              {showInteractiveMap ? t('analyticsPage.hideInteractiveBtn') : t('analyticsPage.openInteractiveBtn')}
            </span>
          </Button>
        }
      >
        {showInteractiveMap && <RouteAnalyticsDashboard />}
      </Card>
    </div>
  );
}
