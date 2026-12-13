import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Download,
  Filter,
  GitCompare,
  MapPin,
  RefreshCw,
  Route,
  TrendingUp,
} from 'lucide-react';
import { Alert, Button, Card, Dropdown, Input, StatCard, Table } from '../ui';
import { COMPLAINT_STATUS_IDS, LEGACY_AND_ALL_CATEGORY_IDS } from '../../data/homepageContent';
import { useTranslation } from '../../i18n/useTranslation';
import { analyticsService } from '../../services/analyticsService';
import { ChartJsCanvas } from './ChartJsCanvas';
import { RouteAnalyticsMap } from './RouteAnalyticsMap';
import './RouteAnalyticsDashboard.css';

const INITIAL_FILTERS = {
  district: '',
  town_area: '',
  route_number: '',
  category: '',
  status: '',
  date_from: '',
  date_to: '',
  compare_from: '',
  compare_to: '',
};

export function RouteAnalyticsDashboard() {
  const { t } = useTranslation();

  const [filters, setFilters] = useState(INITIAL_FILTERS);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  const [drillDistrict, setDrillDistrict] = useState('');
  const [drillData, setDrillData] = useState(null);
  const [drillLoading, setDrillLoading] = useState(false);

  const loadAnalytics = useCallback(async (activeFilters) => {
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await analyticsService.getOverview(activeFilters);
      setData(res?.data || null);
    } catch (err) {
      setErrorMsg(err.message || t('common.error'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  const loadDistrictDrilldown = useCallback(async (districtName, currentFilters) => {
    if (!districtName) {
      setDrillDistrict('');
      setDrillData(null);
      return;
    }
    setDrillDistrict(districtName);
    setDrillLoading(true);
    try {
      const res = await analyticsService.getDistrictRoutes(districtName, {
        date_from: currentFilters.date_from,
        date_to: currentFilters.date_to,
        category: currentFilters.category,
        status: currentFilters.status,
      });
      setDrillData(res?.data || null);
    } catch {
      setDrillData(null);
    } finally {
      setDrillLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics(INITIAL_FILTERS);
  }, [loadAnalytics]);

  const handleApply = (e) => {
    e?.preventDefault?.();
    loadAnalytics(filters);
    if (filters.district) {
      loadDistrictDrilldown(filters.district, filters);
    }
  };

  const handleReset = () => {
    setFilters(INITIAL_FILTERS);
    setDrillDistrict('');
    setDrillData(null);
    loadAnalytics(INITIAL_FILTERS);
  };

  const handleDistrictClick = (districtName) => {
    loadDistrictDrilldown(districtName, filters);
  };

  const cards = data?.cards || {};
  const charts = data?.charts || {};
  const options = data?.filter_options || {};

  const districtOptions = (options.districts || []).map((d) => ({ value: d, label: d }));
  const routeOptions = (options.routes || []).map((r) => ({ value: r, label: r }));
  const categoryOptions = (options.categories?.length ? options.categories : LEGACY_AND_ALL_CATEGORY_IDS).map(
    (c) => ({ value: c, label: t(`categories.${c}.title`, {}, c) })
  );
  const statusOptions = (options.statuses?.length ? options.statuses : COMPLAINT_STATUS_IDS).map((s) => ({
    value: s,
    label: t(`statuses.${s}`, {}, s),
  }));

  const monthlyLineData = useMemo(() => {
    const rows = charts.monthly_trend || [];
    return {
      labels: rows.map((r) => r.month),
      datasets: [
        {
          label: t('analyticsPage.cardTotal'),
          data: rows.map((r) => r.total),
          borderColor: '#1b5e3a',
          backgroundColor: 'rgba(27, 94, 58, 0.16)',
          tension: 0.3,
          fill: true,
        },
        {
          label: t('analyticsPage.cardResolved'),
          data: rows.map((r) => r.resolved),
          borderColor: '#0284c7',
          backgroundColor: 'rgba(2, 132, 199, 0.12)',
          tension: 0.3,
        },
      ],
    };
  }, [charts.monthly_trend, t]);

  const categoryBarData = useMemo(() => {
    const rows = charts.by_category || [];
    return {
      labels: rows.map((r) => t(`categories.${r.category}.title`, {}, r.category)),
      datasets: [
        {
          label: t('analyticsPage.cardTotal'),
          data: rows.map((r) => r.count),
          backgroundColor: ['#1b5e3a', '#0f766e', '#d97706', '#2563eb', '#64748b'],
          borderRadius: 6,
        },
      ],
    };
  }, [charts.by_category, t]);

  const districtBarData = useMemo(() => {
    const rows = (charts.by_district || []).slice(0, 10);
    return {
      labels: rows.map((r) => r.district),
      datasets: [
        {
          label: t('analyticsPage.cardTotal'),
          data: rows.map((r) => r.count),
          backgroundColor: '#1b5e3a',
          borderRadius: 6,
        },
        {
          label: t('analyticsPage.cardResolved'),
          data: rows.map((r) => r.resolved_count),
          backgroundColor: '#86efac',
          borderRadius: 6,
        },
      ],
    };
  }, [charts.by_district, t]);

  const statusDoughnutData = useMemo(() => {
    const rows = charts.by_status || [];
    return {
      labels: rows.map((r) => t(`statuses.${r.status}`, {}, r.status)),
      datasets: [
        {
          data: rows.map((r) => r.count),
          backgroundColor: ['#2563eb', '#d97706', '#7c3aed', '#0f766e', '#16a34a', '#dc2626', '#64748b'],
        },
      ],
    };
  }, [charts.by_status, t]);

  const routeBarData = useMemo(() => {
    const rows = (charts.by_route || []).slice(0, 10);
    return {
      labels: rows.map((r) => `${t('complaints.routeLabel')} ${r.route_number}`),
      datasets: [
        {
          label: t('analyticsPage.cardTotal'),
          data: rows.map((r) => r.count),
          backgroundColor: '#0f766e',
          borderRadius: 6,
        },
      ],
    };
  }, [charts.by_route, t]);

  const exportUrl = analyticsService.getCsvExportUrl(filters);

  return (
    <div className="stack-lg">
      {/* Filter Bar + CSV Export */}
      <Card
        title={
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
            <Filter size={18} aria-hidden="true" />
            <span>{t('analyticsPage.filtersTitle')}</span>
          </span>
        }
        headerActions={
          <a href={exportUrl} download="anonymized-route-analytics.csv" style={{ textDecoration: 'none' }}>
            <Button type="button" size="sm" variant="secondary">
              <Download size={14} aria-hidden="true" />
              <span>{t('analyticsPage.downloadCsvBtn')}</span>
            </Button>
          </a>
        }
      >
        <form onSubmit={handleApply} className="stack-md">
          <div className="anl-filter-grid">
            <Dropdown
              id="anl-district"
              label={t('analyticsPage.filterDistrict')}
              value={filters.district}
              onChange={(e) => setFilters((p) => ({ ...p, district: e.target.value }))}
              placeholder={t('common.all')}
              options={districtOptions}
            />
            <Input
              id="anl-town"
              label={t('analyticsPage.filterTown')}
              value={filters.town_area}
              onChange={(e) => setFilters((p) => ({ ...p, town_area: e.target.value }))}
              placeholder={t('analyticsPage.townPlaceholder')}
            />
            <Dropdown
              id="anl-route"
              label={t('analyticsPage.filterRoute')}
              value={filters.route_number}
              onChange={(e) => setFilters((p) => ({ ...p, route_number: e.target.value }))}
              placeholder={t('common.all')}
              options={routeOptions}
            />
            <Dropdown
              id="anl-category"
              label={t('analyticsPage.filterCategory')}
              value={filters.category}
              onChange={(e) => setFilters((p) => ({ ...p, category: e.target.value }))}
              placeholder={t('common.all')}
              options={categoryOptions}
            />
            <Dropdown
              id="anl-status"
              label={t('analyticsPage.filterStatus')}
              value={filters.status}
              onChange={(e) => setFilters((p) => ({ ...p, status: e.target.value }))}
              placeholder={t('common.all')}
              options={statusOptions}
            />
            <div className="grid-2">
              <Input
                id="anl-date-from"
                label={t('analyticsPage.filterDateFrom')}
                type="date"
                value={filters.date_from}
                onChange={(e) => setFilters((p) => ({ ...p, date_from: e.target.value }))}
              />
              <Input
                id="anl-date-to"
                label={t('analyticsPage.filterDateTo')}
                type="date"
                value={filters.date_to}
                onChange={(e) => setFilters((p) => ({ ...p, date_to: e.target.value }))}
              />
            </div>
          </div>

          <div className="anl-filter-grid" style={{ alignItems: 'end' }}>
            <Input
              id="anl-compare-from"
              label={t('analyticsPage.compareFrom')}
              type="date"
              value={filters.compare_from}
              onChange={(e) => setFilters((p) => ({ ...p, compare_from: e.target.value }))}
            />
            <Input
              id="anl-compare-to"
              label={t('analyticsPage.compareTo')}
              type="date"
              value={filters.compare_to}
              onChange={(e) => setFilters((p) => ({ ...p, compare_to: e.target.value }))}
            />
            <div className="cluster">
              <Button type="submit" variant="primary" loading={loading}>
                <RefreshCw size={14} aria-hidden="true" />
                <span>{t('analyticsPage.applyBtn')}</span>
              </Button>
              <Button type="button" variant="secondary" onClick={handleReset}>
                {t('analyticsPage.resetBtn')}
              </Button>
            </div>
          </div>
        </form>
      </Card>

      {errorMsg && (
        <Alert variant="danger" title={t('common.error')}>
          {errorMsg}
        </Alert>
      )}

      {data?.comparison && (
        <Alert variant="info" title={t('analyticsPage.comparisonTitle')}>
          {t('analyticsPage.comparisonSummary', {
            current: data.comparison.current_count,
            previous: data.comparison.previous_count,
            delta:
              data.comparison.delta_count >= 0
                ? `+${data.comparison.delta_count}`
                : String(data.comparison.delta_count),
            pct: data.comparison.delta_pct,
          })}
        </Alert>
      )}

      {/* 6 Analytics KPI Cards */}
      <div className="anl-kpi-grid">
        <StatCard
          label={t('analyticsPage.cardTotal')}
          value={cards.total_complaints ?? 0}
          icon={BarChart3}
        />
        <StatCard
          label={t('analyticsPage.cardTopCategory')}
          value={
            cards.most_reported_category
              ? t(`categories.${cards.most_reported_category.category}.title`, {}, cards.most_reported_category.category)
              : '—'
          }
          helper={
            cards.most_reported_category
              ? `${cards.most_reported_category.count} ${t('analyticsPage.reportsUnit')}`
              : undefined
          }
          icon={BarChart3}
        />
        <StatCard
          label={t('analyticsPage.cardTopDistrict')}
          value={cards.most_reported_district?.district || '—'}
          helper={
            cards.most_reported_district
              ? `${cards.most_reported_district.count} ${t('analyticsPage.reportsUnit')}`
              : undefined
          }
          icon={MapPin}
        />
        <StatCard
          label={t('analyticsPage.cardTopRoute')}
          value={cards.most_reported_route ? `${t('complaints.routeLabel')} ${cards.most_reported_route.route_number}` : '—'}
          helper={
            cards.most_reported_route
              ? `${cards.most_reported_route.count} ${t('analyticsPage.reportsUnit')}`
              : undefined
          }
          icon={Route}
        />
        <StatCard
          label={t('analyticsPage.cardResolved')}
          value={cards.resolved_complaints ?? 0}
          helper={`${cards.resolution_rate_pct ?? 0}%`}
          icon={CheckCircle2}
        />
        <StatCard
          label={t('analyticsPage.cardMonthlyTrend')}
          value={cards.latest_month?.total ?? 0}
          helper={
            cards.monthly_trend_delta !== undefined
              ? `${cards.monthly_trend_delta >= 0 ? '+' : ''}${cards.monthly_trend_delta} ${t('analyticsPage.vsPrevMonth')}`
              : undefined
          }
          icon={TrendingUp}
        />
      </div>

      {/* Interactive Leaflet & OpenStreetMap Visualization */}
      <RouteAnalyticsMap mapData={data?.map} onSelectDistrict={handleDistrictClick} />

      {/* District-to-Route Drill-Down */}
      {(charts.by_district || []).length > 0 && (
        <Card
          title={
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <GitCompare size={18} aria-hidden="true" />
              <span>{t('analyticsPage.drilldownTitle')}</span>
            </span>
          }
          subtitle={t('analyticsPage.drilldownSubtitle')}
        >
          <div className="stack-md">
            <div className="anl-drilldown-grid">
              {(charts.by_district || []).slice(0, 12).map((d) => (
                <button
                  key={d.district}
                  type="button"
                  className={`anl-district-pill ${drillDistrict === d.district ? 'anl-district-pill--active' : ''}`}
                  onClick={() => handleDistrictClick(d.district)}
                >
                  <span>{d.district}</span>
                  <span className="off-tag">{d.count}</span>
                </button>
              ))}
            </div>

            {drillLoading && <p className="muted-copy">{t('analyticsPage.loadingDrilldown')}</p>}

            {drillData && !drillLoading && (
              <div className="stack-sm">
                <strong>
                  {t('analyticsPage.drilldownActiveHeading', {
                    district: drillData.district,
                    count: drillData.total_complaints,
                  })}
                </strong>
                <Table
                  caption={drillData.district}
                  columns={[
                    { key: 'route_number', header: t('analyticsPage.filterRoute') },
                    { key: 'count', header: t('analyticsPage.cardTotal'), align: 'right' },
                    { key: 'resolved_count', header: t('analyticsPage.cardResolved'), align: 'right' },
                    {
                      key: 'top_stops',
                      header: t('analyticsPage.frequentStopsLabel'),
                      render: (r) => (r.top_stops || []).map((s) => `${s.stop} (${s.count})`).join(', ') || '—',
                    },
                  ]}
                  data={drillData.routes || []}
                  rowKey="route_number"
                />
              </div>
            )}
          </div>
        </Card>
      )}

      {/* 5 Chart.js Visualizations */}
      <div className="anl-charts-grid">
        <Card title={t('analyticsPage.chartMonthlyLine')}>
          <ChartJsCanvas
            type="line"
            data={monthlyLineData}
            ariaLabel={t('analyticsPage.chartMonthlyLine')}
          />
        </Card>

        <Card title={t('analyticsPage.chartCategoryBar')}>
          <ChartJsCanvas
            type="bar"
            data={categoryBarData}
            ariaLabel={t('analyticsPage.chartCategoryBar')}
          />
        </Card>

        <Card title={t('analyticsPage.chartDistrictBar')}>
          <ChartJsCanvas
            type="bar"
            data={districtBarData}
            options={{ indexAxis: 'y' }}
            ariaLabel={t('analyticsPage.chartDistrictBar')}
          />
        </Card>

        <Card title={t('analyticsPage.chartStatusDoughnut')}>
          <ChartJsCanvas
            type="doughnut"
            data={statusDoughnutData}
            ariaLabel={t('analyticsPage.chartStatusDoughnut')}
          />
        </Card>
      </div>

      <Card title={t('analyticsPage.chartRouteBar')}>
        <ChartJsCanvas
          type="bar"
          data={routeBarData}
          ariaLabel={t('analyticsPage.chartRouteBar')}
          height={280}
        />
      </Card>
    </div>
  );
}
