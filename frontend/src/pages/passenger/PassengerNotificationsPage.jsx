import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Eye } from 'lucide-react';
import { EmptyStateIllustration } from '../../components/common/EmptyStateIllustration';
import { ErrorState } from '../../components/common/ErrorState';
import { LoadingState } from '../../components/common/LoadingState';
import { PageHeader } from '../../components/common/PageHeader';
import { Button, Card, StatusBadge } from '../../components/ui';
import { translateApiError } from '../../i18n/errorTranslator';
import { useTranslation } from '../../i18n/useTranslation';
import { passengerService } from '../../services/passengerService';

function formatDateTime(isoValue) {
  if (!isoValue) return '-';
  const dt = new Date(isoValue);
  return Number.isNaN(dt.getTime()) ? String(isoValue) : dt.toLocaleString();
}

export function PassengerNotificationsPage() {
  const { t } = useTranslation();
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorObj, setErrorObj] = useState(null);

  const loadNotifications = useCallback(() => {
    setLoading(true);
    setErrorObj(null);
    passengerService
      .getNotifications()
      .then((res) => setNotifications(res.data?.notifications || []))
      .catch((err) => setErrorObj(err))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  if (loading) return <LoadingState message={t('passenger.notifications.loading')} />;
  if (errorObj) {
    return (
      <ErrorState
        title={t('passenger.errorTitle')}
        message={translateApiError(errorObj, t)}
        onRetry={loadNotifications}
      />
    );
  }

  return (
    <div className="stack-lg">
      <PageHeader
        eyebrow={t('passenger.nav.notifications')}
        title={t('passenger.notifications.title')}
        subtitle={t('passenger.notifications.subtitle')}
        actions={
          <Link to="/notifications">
            <Button variant="secondary" size="sm">
              <Bell size={14} aria-hidden="true" />
              <span>{t('notifCentre.openCentreLink')}</span>
            </Button>
          </Link>
        }
      />

      {notifications.length === 0 ? (
        <EmptyStateIllustration
          title={t('passenger.notifications.emptyTitle')}
          description={t('passenger.notifications.emptyBody')}
          actionLabel={t('passenger.quick.register')}
          actionTo="/dashboard/register"
        />
      ) : (
        <div className="stack-md">
          {notifications.map((item) => (
            <Card
              key={item.id}
              title={`${item.tracking_code} • ${t('passenger.colRoute')} ${item.route_number}`}
              subtitle={formatDateTime(item.created_at)}
              headerActions={<StatusBadge status={item.new_status} />}
              footer={
                <Link to={`/dashboard/complaints/${encodeURIComponent(item.tracking_code)}`}>
                  <Button variant="outline" size="sm" leftIcon={<Eye size={14} />}>
                    {t('passenger.viewDetails')}
                  </Button>
                </Link>
              }
            >
              <div className="stack-sm">
                <p style={{ margin: 0 }}>{item.remarks}</p>
                {item.actor_name && (
                  <span className="cluster" style={{ fontSize: 'var(--text-xs)', color: 'var(--color-primary)', fontWeight: 700 }}>
                    <Bell size={13} aria-hidden="true" />
                    <span>
                      {item.actor_name} ({t(`roles.${item.actor_role || 'officer'}`)})
                    </span>
                  </span>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
