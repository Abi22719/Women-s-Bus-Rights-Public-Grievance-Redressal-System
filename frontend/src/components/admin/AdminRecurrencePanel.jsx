import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, GitCompare, RefreshCw, ShieldAlert, Unlink } from 'lucide-react';
import { Alert, Button, Card, Input, StatCard, StatusBadge, Table } from '../ui';
import { useToast } from '../../context/ToastContext';
import { translateApiError } from '../../i18n/errorTranslator';
import { useTranslation } from '../../i18n/useTranslation';
import { dashboardService } from '../../services/dashboardService';

export function AdminRecurrencePanel({ onInspectComplaint, formatDateTime }) {
  const { t } = useTranslation();
  const { showToast } = useToast();

  const [threshold, setThreshold] = useState('0.55');
  const [windowDays, setWindowDays] = useState('14');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [notesByKey, setNotesByKey] = useState({});
  const [savingKey, setSavingKey] = useState('');

  const loadAnalysis = useCallback(
    async (customParams = null) => {
      setLoading(true);
      setErrorMsg('');
      try {
        const res = await dashboardService.getAdminRecurrence(
          customParams || { threshold, window_days: windowDays }
        );
        const payload = res?.data || null;
        setData(payload);
        if (payload?.threshold !== undefined) setThreshold(String(payload.threshold));
        if (payload?.window_days !== undefined) setWindowDays(String(payload.window_days));
        const initialNotes = {};
        (payload?.similar_groups || []).forEach((g) => {
          initialNotes[g.cluster_key] = g.review_notes || '';
        });
        setNotesByKey((prev) => ({ ...initialNotes, ...prev }));
      } catch (err) {
        setErrorMsg(translateApiError(err, t));
      } finally {
        setLoading(false);
      }
    },
    [threshold, windowDays, t]
  );

  useEffect(() => {
    loadAnalysis({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleReview = async (group, decision) => {
    setSavingKey(`${group.cluster_key}-${decision}`);
    try {
      await dashboardService.reviewRecurrenceCluster({
        cluster_key: group.cluster_key,
        cluster_type: group.cluster_type || 'similarity',
        complaint_codes: group.complaint_codes || [],
        decision,
        review_notes: (notesByKey[group.cluster_key] || '').trim(),
      });
      showToast({
        variant: 'success',
        title: t('common.ok'),
        message: t('recurrence.toastReviewed'),
      });
      await loadAnalysis({ threshold, window_days: windowDays });
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('recurrence.errorTitle'),
        message: translateApiError(err, t),
      });
    } finally {
      setSavingKey('');
    }
  };

  const summary = data?.summary || {};
  const similarGroups = data?.similar_groups || [];
  const repeatedRoutes = data?.repeated_routes || [];
  const frequentStops = data?.frequent_bus_stops || [];
  const byDistrict = data?.by_district_recurrence || [];
  const monthlyTrends = data?.monthly_trends || [];
  const reviewAlerts = data?.review_alerts || [];

  const decisionBadgeLabel = (dec) => {
    if (dec === 'confirmed_related') return t('recurrence.decisionConfirmedRelated');
    if (dec === 'separated_unrelated') return t('recurrence.decisionSeparatedUnrelated');
    return t('recurrence.decisionPending');
  };

  return (
    <div className="stack-md">
      <Alert variant="warning" title={t('recurrence.title')}>
        <span style={{ display: 'inline-flex', alignItems: 'flex-start', gap: '0.45rem' }}>
          <ShieldAlert size={16} aria-hidden="true" style={{ flexShrink: 0, marginTop: '2px' }} />
          <span>{t('recurrence.safeguardBanner')}</span>
        </span>
      </Alert>

      <Card title={t('recurrence.eyebrow')} subtitle={t('recurrence.subtitle')}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            loadAnalysis({ threshold, window_days: windowDays });
          }}
          className="adm-filter-grid"
          style={{ alignItems: 'end' }}
        >
          <Input
            id="rec-threshold"
            label={t('recurrence.thresholdLabel')}
            type="number"
            min="0.20"
            max="0.95"
            step="0.05"
            value={threshold}
            onChange={(e) => setThreshold(e.target.value)}
          />
          <Input
            id="rec-window-days"
            label={t('recurrence.windowDaysLabel')}
            type="number"
            min="1"
            max="90"
            value={windowDays}
            onChange={(e) => setWindowDays(e.target.value)}
          />
          <div>
            <Button type="submit" variant="primary" loading={loading}>
              <RefreshCw size={15} aria-hidden="true" />
              <span>{t('recurrence.rescanBtn')}</span>
            </Button>
          </div>
        </form>
      </Card>

      {errorMsg && (
        <Alert variant="danger" title={t('recurrence.errorTitle')}>
          {errorMsg}
        </Alert>
      )}

      <div className="adm-kpi-grid">
        <StatCard
          label={t('recurrence.groupsTitle')}
          value={summary.similar_groups_count ?? 0}
          icon={GitCompare}
        />
        <StatCard
          label={t('recurrence.routesTitle')}
          value={summary.repeated_routes_count ?? 0}
          icon={RefreshCw}
        />
        <StatCard
          label={t('recurrence.stopsTitle')}
          value={summary.frequent_stops_count ?? 0}
          icon={AlertTriangle}
        />
        <StatCard
          label={t('recurrence.alertsTitle')}
          value={summary.alerts_count ?? 0}
          icon={ShieldAlert}
        />
      </div>

      {/* Review-Required Alerts */}
      <Card title={`${t('recurrence.alertsTitle')} (${reviewAlerts.length})`}>
        {reviewAlerts.length === 0 ? (
          <p className="muted-copy">{t('recurrence.noAlerts')}</p>
        ) : (
          <div className="stack-sm">
            {reviewAlerts.map((al) => (
              <Alert
                key={al.alert_id}
                variant={al.severity === 'high' ? 'danger' : 'warning'}
                title={al.title}
              >
                <p style={{ margin: '0 0 0.25rem', fontSize: 'var(--text-sm)' }}>{al.summary}</p>
                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)' }}>
                  {(al.tracking_codes || []).join(', ')}
                </div>
              </Alert>
            ))}
          </div>
        )}
      </Card>

      {/* Similar Complaint Groups with Human Review */}
      <Card title={`${t('recurrence.groupsTitle')} (${similarGroups.length})`}>
        {loading && !data ? (
          <p className="muted-copy">{t('recurrence.loading')}</p>
        ) : similarGroups.length === 0 ? (
          <p className="muted-copy">{t('recurrence.noGroups')}</p>
        ) : (
          <div className="stack-md">
            {similarGroups.map((grp) => (
              <div
                key={grp.cluster_key}
                className="adm-note-card stack-sm"
                style={{ borderLeft: '4px solid var(--color-primary)' }}
              >
                <div className="cluster" style={{ justifyContent: 'space-between' }}>
                  <div className="cluster">
                    <strong>{grp.complaint_codes.join(' • ')}</strong>
                    <span className="off-tag">
                      {t('recurrence.similarityBadge', { pct: Math.round(grp.similarity_score * 100) })}
                    </span>
                    <span className="off-tag">
                      {t('recurrence.spanBadge', { days: grp.window_span_days })}
                    </span>
                  </div>
                  <span className="off-tag off-tag--internal">
                    {t('recurrence.decisionLabel')}: {decisionBadgeLabel(grp.human_decision)}
                  </span>
                </div>

                <div style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)' }}>
                  <strong>{t('recurrence.signalsLabel')}:</strong> {(grp.match_signals || []).join(', ')} •{' '}
                  {t('recurrence.colDistrict')}: {(grp.districts || []).join(', ')} •{' '}
                  {t('recurrence.colRoute')}: {(grp.routes || []).join(', ')}
                </div>

                <div className="stack-sm">
                  {(grp.complaints || []).map((c) => (
                    <div
                      key={c.tracking_code}
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        padding: '0.55rem',
                        borderRadius: 'var(--radius-md)',
                        backgroundColor: '#ffffff',
                        border: '1px solid var(--color-border)',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: '1 1 280px' }}>
                        <div className="cluster" style={{ gap: '0.4rem' }}>
                          <strong>{c.tracking_code}</strong>
                          <StatusBadge status={c.status} />
                          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)' }}>
                            {c.route_number} • {c.boarding_stop} ({c.district}) • {formatDateTime?.(c.incident_time)}
                          </span>
                        </div>
                        <p style={{ margin: '0.25rem 0 0', fontSize: 'var(--text-xs)' }}>
                          {c.description_excerpt}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => onInspectComplaint?.(c.tracking_code)}
                      >
                        <Eye size={14} aria-hidden="true" />
                        <span>{t('recurrence.inspectComplaintBtn')}</span>
                      </Button>
                    </div>
                  ))}
                </div>

                <Input
                  label={t('recurrence.notesLabel')}
                  value={notesByKey[grp.cluster_key] ?? ''}
                  onChange={(e) =>
                    setNotesByKey((prev) => ({ ...prev, [grp.cluster_key]: e.target.value }))
                  }
                  placeholder={t('recurrence.notesPlaceholder')}
                />
                <div className="cluster">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    loading={savingKey === `${grp.cluster_key}-confirmed_related`}
                    onClick={() => handleReview(grp, 'confirmed_related')}
                  >
                    <CheckCircle2 size={14} aria-hidden="true" />
                    <span>{t('recurrence.confirmRelatedBtn')}</span>
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    loading={savingKey === `${grp.cluster_key}-separated_unrelated`}
                    onClick={() => handleReview(grp, 'separated_unrelated')}
                  >
                    <Unlink size={14} aria-hidden="true" />
                    <span>{t('recurrence.separateUnrelatedBtn')}</span>
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <div className="grid-2">
        <Card title={t('recurrence.routesTitle')}>
          <Table
            caption={t('recurrence.routesTitle')}
            columns={[
              { key: 'route_number', header: t('recurrence.colRoute') },
              { key: 'district', header: t('recurrence.colDistrict') },
              { key: 'total_reports', header: t('recurrence.colTotal'), align: 'right' },
              { key: 'window_reports', header: t('recurrence.colWindow'), align: 'right' },
              { key: 'stops_affected', header: t('recurrence.colStopsAffected'), align: 'right' },
            ]}
            data={repeatedRoutes}
            rowKey={(r) => `${r.route_number}-${r.district}`}
          />
        </Card>

        <Card title={t('recurrence.stopsTitle')}>
          <Table
            caption={t('recurrence.stopsTitle')}
            columns={[
              { key: 'boarding_stop', header: t('recurrence.colStop') },
              { key: 'district', header: t('recurrence.colDistrict') },
              { key: 'total_reports', header: t('recurrence.colTotal'), align: 'right' },
              { key: 'window_reports', header: t('recurrence.colWindow'), align: 'right' },
              {
                key: 'routes_affected',
                header: t('recurrence.colRoutesAffected'),
                render: (r) => (r.routes_affected || []).join(', '),
              },
            ]}
            data={frequentStops}
            rowKey={(r) => `${r.district}-${r.boarding_stop}`}
          />
        </Card>
      </div>

      <div className="grid-2">
        <Card title={t('recurrence.districtTitle')}>
          <Table
            caption={t('recurrence.districtTitle')}
            columns={[
              { key: 'district', header: t('recurrence.colDistrict') },
              { key: 'total_complaints', header: t('recurrence.colTotal'), align: 'right' },
              { key: 'window_complaints', header: t('recurrence.colWindow'), align: 'right' },
              { key: 'repeated_route_count', header: t('recurrence.routesTitle'), align: 'right' },
              { key: 'frequent_stop_count', header: t('recurrence.stopsTitle'), align: 'right' },
            ]}
            data={byDistrict}
            rowKey="district"
          />
        </Card>

        <Card title={t('recurrence.trendsTitle')}>
          <Table
            caption={t('recurrence.trendsTitle')}
            columns={[
              { key: 'month', header: t('recurrence.colMonth') },
              { key: 'total_complaints', header: t('recurrence.colTotal'), align: 'right' },
              { key: 'recurring_complaints', header: t('recurrence.colRecurring'), align: 'right' },
              {
                key: 'recurrence_rate_pct',
                header: t('recurrence.colRate'),
                align: 'right',
                render: (r) => `${r.recurrence_rate_pct}%`,
              },
            ]}
            data={monthlyTrends}
            rowKey="month"
          />
        </Card>
      </div>
    </div>
  );
}
