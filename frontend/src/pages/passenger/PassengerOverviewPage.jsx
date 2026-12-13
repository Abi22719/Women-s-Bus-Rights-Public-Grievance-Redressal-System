import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCircle2,
  ClipboardList,
  Clock,
  Eye,
  FilePlus2,
  FolderOpen,
  Mic,
  Search,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { EmptyStateIllustration } from '../../components/common/EmptyStateIllustration';
import { ErrorState } from '../../components/common/ErrorState';
import { LoadingState } from '../../components/common/LoadingState';
import { PageHeader } from '../../components/common/PageHeader';
import { Button, Card, StatCard, StatusBadge, Table } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { translateApiError } from '../../i18n/errorTranslator';
import { useTranslation } from '../../i18n/useTranslation';
import { passengerService } from '../../services/passengerService';
import './PassengerDashboard.css';

function formatShortDate(isoValue) {
  if (!isoValue) return '-';
  const dt = new Date(isoValue);
  if (Number.isNaN(dt.getTime())) return String(isoValue);
  return dt.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function PassengerOverviewPage() {
  const { user } = useAuth();
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorObj, setErrorObj] = useState(null);

  const loadOverview = useCallback(() => {
    setLoading(true);
    setErrorObj(null);
    passengerService
      .getOverview()
      .then((res) => setData(res.data))
      .catch((err) => setErrorObj(err))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  if (loading) return <LoadingState message={t('passenger.loadingOverview')} />;
  if (errorObj) {
    return (
      <ErrorState
        title={t('passenger.errorTitle')}
        message={translateApiError(errorObj, t)}
        onRetry={loadOverview}
      />
    );
  }

  const stats = data?.stats || {};
  const recent = data?.recent_complaints || [];

  const columns = [
    { key: 'tracking_code', header: t('passenger.colId') },
    { key: 'route_number', header: t('passenger.colRoute') },
    {
      key: 'district',
      header: t('passenger.colDistrict'),
      render: (r) => r.district || '-',
    },
    {
      key: 'incident_time',
      header: t('passenger.colIncidentDate'),
      render: (r) => formatShortDate(r.incident_time),
    },
    {
      key: 'category',
      header: t('passenger.colCategory'),
      render: (r) => t(`categories.${r.category}.title`),
    },
    {
      key: 'status',
      header: t('passenger.colStatus'),
      render: (r) => <StatusBadge status={r.status} />,
    },
    {
      key: 'updated_at',
      header: t('passenger.colLastUpdated'),
      render: (r) => formatShortDate(r.updated_at || r.created_at),
    },
    {
      key: 'actions',
      header: t('passenger.colActions'),
      align: 'right',
      render: (r) => (
        <Link to={`/dashboard/complaints/${encodeURIComponent(r.tracking_code)}`}>
          <Button variant="outline" size="sm" leftIcon={<Eye size={14} />}>
            {t('passenger.viewDetails')}
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <div className="stack-lg">
      <PageHeader
        eyebrow={t('passenger.overviewEyebrow')}
        title={t('passenger.welcomeTitle', { name: user?.full_name || t('roles.citizen') })}
        subtitle={t('passenger.overviewSubtitle')}
      />

      {/* 1. Statistic Cards (Authenticated user's DB records only) */}
      <section aria-label={t('passenger.statsRegionLabel')}>
        <div className="psg-stats-grid">
          <StatCard
            label={t('passenger.stats.total')}
            value={stats.total_complaints ?? 0}
            icon={ClipboardList}
          />
          <StatCard
            label={t('passenger.stats.submitted')}
            value={stats.submitted_count ?? 0}
            icon={Send}
          />
          <StatCard
            label={t('passenger.stats.underReview')}
            value={stats.under_review_count ?? 0}
            icon={Clock}
            trendTone="accent"
          />
          <StatCard
            label={t('passenger.stats.investigation')}
            value={stats.investigation_count ?? 0}
            icon={ShieldAlert}
            trendTone="accent"
          />
          <StatCard
            label={t('passenger.stats.resolved')}
            value={stats.resolved_count ?? 0}
            icon={CheckCircle2}
          />
        </div>
      </section>

      {/* 2. Quick Actions */}
      <section aria-labelledby="quick-actions-heading" className="stack-sm">
        <h2 id="quick-actions-heading" style={{ fontSize: 'var(--text-xl)', margin: 0 }}>
          {t('passenger.quickActionsHeading')}
        </h2>
        <div className="psg-quick-grid">
          <Link to="/dashboard/register" className="psg-quick-btn psg-quick-btn--accent">
            <span className="psg-quick-btn__icon" aria-hidden="true">
              <FilePlus2 size={20} />
            </span>
            <span>{t('passenger.quick.register')}</span>
          </Link>

          <Link to="/dashboard/track" className="psg-quick-btn">
            <span className="psg-quick-btn__icon" aria-hidden="true">
              <Search size={20} />
            </span>
            <span>{t('passenger.quick.track')}</span>
          </Link>

          <Link to="/dashboard/voice" className="psg-quick-btn psg-quick-btn--accent">
            <span className="psg-quick-btn__icon" aria-hidden="true">
              <Mic size={20} />
            </span>
            <span>{t('passenger.quick.voice')}</span>
          </Link>

          <Link to="/dashboard/complaints" className="psg-quick-btn">
            <span className="psg-quick-btn__icon" aria-hidden="true">
              <FolderOpen size={20} />
            </span>
            <span>{t('passenger.quick.previous')}</span>
          </Link>
        </div>
      </section>

      {/* 3. Recent Complaints */}
      <Card
        title={t('passenger.recentTitle')}
        subtitle={t('passenger.recentSubtitle')}
        headerActions={
          recent.length > 0 ? (
            <Link to="/dashboard/complaints" style={{ fontSize: 'var(--text-sm)', fontWeight: 700 }}>
              {t('passenger.viewAllLink')}
            </Link>
          ) : null
        }
      >
        {recent.length === 0 ? (
          <EmptyStateIllustration
            title={t('passenger.emptyTitle')}
            description={t('passenger.emptyBody')}
            actionLabel={t('passenger.quick.register')}
            actionTo="/dashboard/register"
          />
        ) : (
          <Table
            caption={t('passenger.recentTitle')}
            columns={columns}
            data={recent}
            rowKey="tracking_code"
          />
        )}
      </Card>
    </div>
  );
}
