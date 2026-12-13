import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye } from 'lucide-react';
import { EmptyStateIllustration } from '../../components/common/EmptyStateIllustration';
import { ErrorState } from '../../components/common/ErrorState';
import { LoadingState } from '../../components/common/LoadingState';
import { PageHeader } from '../../components/common/PageHeader';
import { Button, Card, Dropdown, Input, StatusBadge, Table } from '../../components/ui';
import { COMPLAINT_CATEGORY_IDS } from '../../data/homepageContent';
import { translateApiError } from '../../i18n/errorTranslator';
import { useTranslation } from '../../i18n/useTranslation';
import { passengerService } from '../../services/passengerService';

function formatShortDate(isoValue) {
  if (!isoValue) return '-';
  const dt = new Date(isoValue);
  if (Number.isNaN(dt.getTime())) return String(isoValue);
  return dt.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

const PASSENGER_FILTER_STATUSES = ['submitted', 'under_review', 'investigation', 'resolved', 'urgent'];

export function PassengerComplaintsPage() {
  const { t } = useTranslation();
  const [complaints, setComplaints] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorObj, setErrorObj] = useState(null);

  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const loadComplaints = useCallback(() => {
    setLoading(true);
    setErrorObj(null);
    passengerService
      .listMyComplaints({
        status: statusFilter,
        category: categoryFilter,
        q: searchQuery.trim(),
      })
      .then((res) => setComplaints(res.data?.complaints || []))
      .catch((err) => setErrorObj(err))
      .finally(() => setLoading(false));
  }, [statusFilter, categoryFilter, searchQuery]);

  useEffect(() => {
    loadComplaints();
  }, [loadComplaints]);

  if (loading && complaints.length === 0) {
    return <LoadingState message={t('passenger.loadingComplaints')} />;
  }
  if (errorObj) {
    return (
      <ErrorState
        title={t('passenger.errorTitle')}
        message={translateApiError(errorObj, t)}
        onRetry={loadComplaints}
      />
    );
  }

  const statusOptions = PASSENGER_FILTER_STATUSES.map((id) => ({
    value: id,
    label: t(`statuses.${id}`),
  }));
  const categoryOptions = COMPLAINT_CATEGORY_IDS.map((id) => ({
    value: id,
    label: t(`categories.${id}.title`),
  }));

  const columns = [
    { key: 'tracking_code', header: t('passenger.colId') },
    { key: 'route_number', header: t('passenger.colRoute') },
    { key: 'district', header: t('passenger.colDistrict'), render: (r) => r.district || '-' },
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
        eyebrow={t('passenger.nav.myComplaints')}
        title={t('passenger.myComplaintsTitle')}
        subtitle={t('passenger.myComplaintsSubtitle')}
        actions={
          <Link to="/dashboard/register" style={{ textDecoration: 'none' }}>
            <Button variant="primary" size="sm">
              {t('passenger.quick.register')}
            </Button>
          </Link>
        }
      />

      <Card title={t('passenger.listCardTitle', { count: complaints.length })}>
        <div className="stack-md">
          <div className="grid-3">
            <Dropdown
              label={t('officer.filterStatusLabel')}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              options={statusOptions}
              placeholder={t('common.all')}
            />
            <Dropdown
              label={t('officer.filterCategoryLabel')}
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              options={categoryOptions}
              placeholder={t('common.all')}
            />
            <Input
              label={t('passenger.searchLabel')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('passenger.searchPlaceholder')}
            />
          </div>

          {complaints.length === 0 ? (
            <EmptyStateIllustration
              title={t('passenger.emptyTitle')}
              description={t('passenger.emptyBody')}
              actionLabel={t('passenger.quick.register')}
              actionTo="/dashboard/register"
            />
          ) : (
            <Table
              caption={t('passenger.myComplaintsTitle')}
              columns={columns}
              data={complaints}
              rowKey="tracking_code"
            />
          )}
        </div>
      </Card>
    </div>
  );
}
