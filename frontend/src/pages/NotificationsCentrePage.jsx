import { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, History, Play, Settings, ShieldAlert } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { EmptyStateIllustration } from '../components/common/EmptyStateIllustration';
import { Alert, Button, Card, Input } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useTranslation } from '../i18n/useTranslation';
import { notificationsService } from '../services/notificationsService';

export function NotificationsCentrePage() {
  const { role } = useAuth();
  const { t, language } = useTranslation();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState('inbox');
  const [filterUnread, setFilterUnread] = useState(false);

  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [prefs, setPrefs] = useState({
    in_app_enabled: true,
    email_enabled: true,
    sms_enabled: false,
    status_updates_enabled: true,
    escalation_alerts_enabled: true,
  });
  const [rules, setRules] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sweeping, setSweeping] = useState(false);

  const formatDateTime = (iso) => {
    if (!iso) return '—';
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return String(iso);
    return dt.toLocaleString(language === 'ta' ? 'ta-IN' : 'en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await notificationsService.listNotifications(filterUnread);
      const data = res?.data || {};
      setNotifications(data.notifications || []);
      setUnreadCount(Number(data.unread_count || 0));
      if (data.preferences) setPrefs(data.preferences);

      if (role === 'admin') {
        const rulesRes = await notificationsService.getEscalationRules();
        setRules(rulesRes?.data?.rules || []);
      }
    } catch (err) {
      showToast({ variant: 'danger', title: t('common.error'), message: err.message });
    } finally {
      setLoading(false);
    }
  }, [filterUnread, role, showToast, t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleMarkRead = async (id) => {
    try {
      await notificationsService.markRead(id);
      setNotifications((prev) => prev.map((it) => (it.id === id ? { ...it, is_read: true } : it)));
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch (err) {
      showToast({ variant: 'danger', title: t('common.error'), message: err.message });
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await notificationsService.markAllRead();
      setNotifications((prev) => prev.map((it) => ({ ...it, is_read: true })));
      setUnreadCount(0);
    } catch (err) {
      showToast({ variant: 'danger', title: t('common.error'), message: err.message });
    }
  };

  const handleSavePrefs = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await notificationsService.updatePreferences(prefs);
      if (res?.data?.preferences) setPrefs(res.data.preferences);
      showToast({ variant: 'success', title: t('common.confirm'), message: t('notifCentre.prefsSaved') });
    } catch (err) {
      showToast({ variant: 'danger', title: t('common.error'), message: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveRules = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await notificationsService.updateEscalationRules(rules);
      if (res?.data?.rules) setRules(res.data.rules);
      showToast({ variant: 'success', title: t('common.confirm'), message: t('notifCentre.rulesSaved') });
    } catch (err) {
      showToast({ variant: 'danger', title: t('common.error'), message: err.message });
    } finally {
      setSaving(false);
    }
  };

  const handleRunSweep = async () => {
    setSweeping(true);
    try {
      const res = await notificationsService.runEscalationSweep();
      const sw = res?.data?.sweep || {};
      showToast({
        variant: 'info',
        title: t('notifCentre.sweepDoneTitle'),
        message: t('notifCentre.sweepDoneBody', {
          count: sw.evaluated_complaints ?? 0,
          unassigned: sw.unassigned_alerts ?? 0,
          overdue: sw.overdue_admin_alerts ?? 0,
        }),
      });
      await loadData();
    } catch (err) {
      showToast({ variant: 'danger', title: t('common.error'), message: err.message });
    } finally {
      setSweeping(false);
    }
  };

  return (
    <div className="container" style={{ paddingBlock: 'var(--space-6)' }}>
      <div className="stack-lg">
        <PageHeader
          eyebrow={t('notifCentre.eyebrow')}
          title={`${t('notifCentre.title')} (${unreadCount})`}
          subtitle={t('notifCentre.subtitle')}
        />

        <div className="cluster">
          <Button
            type="button"
            size="sm"
            variant={activeTab === 'inbox' ? 'primary' : 'secondary'}
            onClick={() => setActiveTab('inbox')}
          >
            <Bell size={14} aria-hidden="true" />
            <span>{t('notifCentre.tabInbox')}</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={activeTab === 'preferences' ? 'primary' : 'secondary'}
            onClick={() => setActiveTab('preferences')}
          >
            <Settings size={14} aria-hidden="true" />
            <span>{t('notifCentre.tabPreferences')}</span>
          </Button>
          {role === 'admin' && (
            <Button
              type="button"
              size="sm"
              variant={activeTab === 'escalation' ? 'primary' : 'secondary'}
              onClick={() => setActiveTab('escalation')}
            >
              <ShieldAlert size={14} aria-hidden="true" />
              <span>{t('notifCentre.tabEscalation')}</span>
            </Button>
          )}
        </div>

        {activeTab === 'inbox' && (
          <Card
            title={t('notifCentre.historyTitle')}
            headerActions={
              <div className="cluster">
                <Button
                  type="button"
                  size="sm"
                  variant={filterUnread ? 'primary' : 'secondary'}
                  onClick={() => setFilterUnread((p) => !p)}
                >
                  <History size={14} aria-hidden="true" />
                  <span>{filterUnread ? t('notifCentre.showingUnread') : t('notifCentre.filterUnreadBtn')}</span>
                </Button>
                {unreadCount > 0 && (
                  <Button type="button" size="sm" variant="secondary" onClick={handleMarkAllRead}>
                    <CheckCheck size={14} aria-hidden="true" />
                    <span>{t('notifCentre.markAllBtn')}</span>
                  </Button>
                )}
              </div>
            }
          >
            {loading ? (
              <p className="muted-copy">{t('common.loading')}</p>
            ) : notifications.length === 0 ? (
              <EmptyStateIllustration title={t('notifCentre.title')} description={t('notifCentre.emptyBody')} />
            ) : (
              <div className="stack-sm">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      padding: 'var(--space-3)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--color-border)',
                      backgroundColor: n.is_read ? '#ffffff' : '#f0fdf4',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.35rem',
                    }}
                  >
                    <div className="cluster" style={{ justifyContent: 'space-between' }}>
                      <strong>{n.title}</strong>
                      <div className="cluster">
                        <span className="muted-copy" style={{ fontSize: 'var(--text-xs)' }}>
                          {formatDateTime(n.created_at)}
                        </span>
                        {!n.is_read && (
                          <Button type="button" size="sm" variant="secondary" onClick={() => handleMarkRead(n.id)}>
                            {t('notifCentre.markReadBtn')}
                          </Button>
                        )}
                      </div>
                    </div>
                    <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>{n.preview_text}</p>
                    {Array.isArray(n.deliveries) && n.deliveries.length > 0 && (
                      <div className="cluster" style={{ gap: '0.35rem', marginTop: '0.2rem' }}>
                        {n.deliveries.map((d) => (
                          <span
                            key={d.id}
                            className={`ntf-delivery-pill ${
                              d.status === 'delivered'
                                ? 'ntf-delivery-pill--delivered'
                                : d.status === 'failed'
                                  ? 'ntf-delivery-pill--failed'
                                  : ''
                            }`}
                          >
                            {d.channel.toUpperCase()}: {d.status}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        )}

        {activeTab === 'preferences' && (
          <Card title={t('notifCentre.tabPreferences')} subtitle={t('notifCentre.prefsSubtitle')}>
            <form onSubmit={handleSavePrefs} className="stack-md">
              {[
                { key: 'in_app_enabled', label: t('notifCentre.prefInApp') },
                { key: 'email_enabled', label: t('notifCentre.prefEmail') },
                { key: 'sms_enabled', label: t('notifCentre.prefSms') },
                { key: 'status_updates_enabled', label: t('notifCentre.prefStatusUpdates') },
                { key: 'escalation_alerts_enabled', label: t('notifCentre.prefEscalations') },
              ].map((opt) => (
                <label key={opt.key} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs[opt.key])}
                    onChange={(e) => setPrefs((p) => ({ ...p, [opt.key]: e.target.checked }))}
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
              <div>
                <Button type="submit" variant="primary" loading={saving}>
                  {t('notifCentre.savePrefsBtn')}
                </Button>
              </div>
            </form>
          </Card>
        )}

        {activeTab === 'escalation' && role === 'admin' && (
          <div className="stack-md">
            <Alert variant="info" title={t('notifCentre.tabEscalation')}>
              {t('notifCentre.escalationPolicyNotice')}
            </Alert>
            <Card
              title={t('notifCentre.tabEscalation')}
              headerActions={
                <Button type="button" size="sm" variant="secondary" loading={sweeping} onClick={handleRunSweep}>
                  <Play size={14} aria-hidden="true" />
                  <span>{t('notifCentre.runSweepBtn')}</span>
                </Button>
              }
            >
              <form onSubmit={handleSaveRules} className="stack-md">
                {rules.map((r, idx) => (
                  <div
                    key={r.rule_code}
                    style={{
                      padding: 'var(--space-3)',
                      borderRadius: 'var(--radius-md)',
                      border: '1px solid var(--color-border)',
                    }}
                  >
                    <div className="cluster" style={{ justifyContent: 'space-between', marginBottom: '0.5rem' }}>
                      <strong>{r.rule_name}</strong>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                        <input
                          type="checkbox"
                          checked={Boolean(r.is_active)}
                          onChange={(e) =>
                            setRules((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, is_active: e.target.checked } : item))
                            )
                          }
                        />
                        <span>{t('notifCentre.ruleActiveLabel')}</span>
                      </label>
                    </div>
                    <p style={{ margin: '0 0 0.5rem', fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)' }}>
                      {r.service_policy_note}
                    </p>
                    <Input
                      label={t('notifCentre.thresholdHoursLabel')}
                      type="number"
                      min="1"
                      max="720"
                      value={String(r.threshold_hours)}
                      onChange={(e) =>
                        setRules((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, threshold_hours: Number(e.target.value) || 24 } : item
                          )
                        )
                      }
                    />
                  </div>
                ))}
                <div>
                  <Button type="submit" variant="primary" loading={saving}>
                    {t('notifCentre.saveRulesBtn')}
                  </Button>
                </div>
              </form>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
