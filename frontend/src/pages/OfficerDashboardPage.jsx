import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileSearch,
  FolderCheck,
  FolderOpen,
  LayoutDashboard,
  ListChecks,
  Menu,
  NotebookPen,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import {
  Alert,
  Button,
  Card,
  Dropdown,
  Input,
  StatCard,
  StatusBadge,
} from '../components/ui';
import { PageHeader } from '../components/common/PageHeader';
import { EmptyStateIllustration } from '../components/common/EmptyStateIllustration';
import { ProtectedEvidenceGallery } from '../components/evidence/ProtectedEvidenceGallery';
import { OfficerCasePanel } from '../components/officer/OfficerCasePanel';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useTranslation } from '../i18n/useTranslation';
import { dashboardService } from '../services/dashboardService';
import './OfficerDashboardPage.css';

const STANDARD_CATEGORIES = [
  'bus_passed_without_stopping',
  'driver_failed_to_stop',
  'refused_travel',
  'bus_stop_negligence',
  'other_service_issue',
];

const NAV_ITEMS = [
  { id: 'overview', icon: LayoutDashboard, labelKey: 'officer.nav.overview' },
  { id: 'assigned', icon: ListChecks, labelKey: 'officer.nav.assigned' },
  { id: 'details', icon: FileSearch, labelKey: 'officer.nav.details' },
  { id: 'evidence', icon: ShieldCheck, labelKey: 'officer.nav.evidence' },
  { id: 'notes', icon: NotebookPen, labelKey: 'officer.nav.notes' },
  { id: 'status_updates', icon: RefreshCw, labelKey: 'officer.nav.statusUpdates' },
  { id: 'completed', icon: FolderCheck, labelKey: 'officer.nav.completed' },
  { id: 'profile', icon: UserCheck, labelKey: 'officer.nav.profile' },
];

export function OfficerDashboardPage() {
  const { user } = useAuth();
  const { t, locale, setLocale } = useTranslation();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [queue, setQueue] = useState([]);
  const [completedCases, setCompletedCases] = useState([]);
  const [metrics, setMetrics] = useState(null);
  const [officerInfo, setOfficerInfo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [searchTerm, setSearchTerm] = useState('');

  const [selectedCode, setSelectedCode] = useState('');
  const [caseDetail, setCaseDetail] = useState(null);
  const [caseLoading, setCaseLoading] = useState(false);

  const [evidenceItems, setEvidenceItems] = useState([]);
  const [evidenceLoading, setEvidenceLoading] = useState(false);

  const [profile, setProfile] = useState(null);
  const [profileMetrics, setProfileMetrics] = useState(null);
  const [profileName, setProfileName] = useState('');
  const [profileLang, setProfileLang] = useState('en');
  const [profileSaving, setProfileSaving] = useState(false);

  const formatDateTime = useCallback(
    (iso) => {
      if (!iso) return '—';
      const parsed = new Date(iso);
      if (Number.isNaN(parsed.getTime())) return String(iso);
      return parsed.toLocaleString(locale === 'ta' ? 'ta-IN' : 'en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
    },
    [locale]
  );

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await dashboardService.getOfficerQueue();
      const data = res?.data || {};
      const rows = data.queue || [];
      setQueue(rows);
      setCompletedCases(
        data.completed_cases || rows.filter((r) => ['resolved', 'closed', 'rejected'].includes(r.status))
      );
      setMetrics(data.metrics || null);
      setOfficerInfo(data.officer || null);
      setSelectedCode((prev) => prev || rows[0]?.tracking_code || '');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  const loadCaseDetail = useCallback(
    async (trackingCode) => {
      if (!trackingCode) {
        setCaseDetail(null);
        return;
      }
      setCaseLoading(true);
      try {
        const res = await dashboardService.getOfficerComplaintDetails(trackingCode);
        setCaseDetail(res?.data || null);
      } catch (err) {
        showToast({ title: t('common.error'), message: err.message, variant: 'danger' });
      } finally {
        setCaseLoading(false);
      }
    },
    [showToast, t]
  );

  const loadEvidence = useCallback(async () => {
    setEvidenceLoading(true);
    try {
      const res = await dashboardService.listOfficerEvidence();
      setEvidenceItems(res?.data?.items || []);
    } catch (err) {
      showToast({ title: t('common.error'), message: err.message, variant: 'danger' });
    } finally {
      setEvidenceLoading(false);
    }
  }, [showToast, t]);

  const loadProfile = useCallback(async () => {
    try {
      const res = await dashboardService.getOfficerProfile();
      const prof = res?.data?.profile || null;
      setProfile(prof);
      setProfileMetrics(res?.data?.metrics || null);
      if (prof) {
        setProfileName(prof.full_name || '');
        setProfileLang(prof.preferred_language || 'en');
      }
    } catch (err) {
      showToast({ title: t('common.error'), message: err.message, variant: 'danger' });
    }
  }, [showToast, t]);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (selectedCode && ['details', 'notes', 'status_updates'].includes(activeTab)) {
      loadCaseDetail(selectedCode);
    }
  }, [selectedCode, activeTab, loadCaseDetail]);

  useEffect(() => {
    if (activeTab === 'evidence') loadEvidence();
    if (activeTab === 'profile') loadProfile();
  }, [activeTab, loadEvidence, loadProfile]);

  const computedMetrics = useMemo(() => {
    if (metrics) return metrics;
    return {
      assigned_complaints: queue.length,
      new_assignments: queue.filter((r) => r.status === 'assigned' && !r.officer_accepted_at).length,
      investigation_count: queue.filter((r) => r.status === 'investigation').length,
      action_taken_count: queue.filter((r) => r.status === 'action_taken').length,
      resolved_count: queue.filter((r) => ['resolved', 'closed'].includes(r.status)).length,
      pending_count: queue.filter((r) => !['resolved', 'closed', 'rejected'].includes(r.status)).length,
    };
  }, [metrics, queue]);

  const categoryOptions = useMemo(() => {
    const merged = new Set(STANDARD_CATEGORIES);
    queue.forEach((row) => {
      if (row.category) merged.add(row.category);
    });
    return Array.from(merged).map((value) => ({
      value,
      label: t(`categories.${value}.title`, {}, value),
    }));
  }, [queue, t]);

  const filteredQueue = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return queue.filter((row) => {
      if (statusFilter && row.status !== statusFilter) return false;
      if (categoryFilter && row.category !== categoryFilter) return false;
      if (
        term &&
        !`${row.tracking_code || ''} ${row.route_number || ''} ${row.district || ''} ${row.boarding_stop || ''}`
          .toLowerCase()
          .includes(term)
      ) {
        return false;
      }
      return true;
    });
  }, [queue, statusFilter, categoryFilter, searchTerm]);

  const handleOpenCase = async (trackingCode, targetTab = 'details') => {
    setSelectedCode(trackingCode);
    setActiveTab(targetTab);
    setMobileMenuOpen(false);
    await loadCaseDetail(trackingCode);
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setProfileSaving(true);
    try {
      const res = await dashboardService.updateOfficerProfile({
        full_name: profileName,
        preferred_language: profileLang,
      });
      setProfile(res?.data?.profile || profile);
      setLocale(profileLang);
      showToast({ title: t('common.ok'), message: t('officer.toastSaved'), variant: 'success' });
    } catch (err) {
      showToast({ title: t('common.error'), message: err.message, variant: 'danger' });
    } finally {
      setProfileSaving(false);
    }
  };

  const renderSidebarContent = () => (
    <>
      <div className="off-sidebar__badge">
        <strong>{t('officer.portalTitle')}</strong>
        <span>{officerInfo?.officer_identifier || user?.full_name || t('roles.officer')}</span>
      </div>
      <nav className="off-nav" aria-label={t('officer.portalTitle')}>
        {NAV_ITEMS.map(({ id, icon: Icon, labelKey }) => (
          <button
            key={id}
            type="button"
            className={`off-nav__btn ${activeTab === id ? 'off-nav__btn--active' : ''}`}
            onClick={() => {
              setActiveTab(id);
              setMobileMenuOpen(false);
            }}
          >
            <Icon size={17} aria-hidden="true" />
            <span>{t(labelKey)}</span>
          </button>
        ))}
      </nav>
    </>
  );

  const renderQueueTable = (rows, emptyText) => {
    if (rows.length === 0) {
      return <EmptyStateIllustration title={t('officer.eyebrow')} description={emptyText} />;
    }

    return (
      <div className="data-table-wrap">
        <table className="data-table">
          <caption className="sr-only">{t('officer.tableCaption')}</caption>
          <thead>
            <tr>
              <th>{t('officer.colTracking')}</th>
              <th>{t('officer.colRoute')}</th>
              <th>{t('officer.colDistrict')}</th>
              <th>{t('officer.colStop')}</th>
              <th>{t('officer.colIncidentTime')}</th>
              <th>{t('officer.colCategory')}</th>
              <th>{t('officer.colPriority')}</th>
              <th>{t('officer.colStatus')}</th>
              <th>{t('officer.colAction')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id || row.tracking_code}>
                <td>
                  <strong>{row.tracking_code}</strong>
                </td>
                <td>{row.route_number || '—'}</td>
                <td>{row.district || '—'}</td>
                <td>{row.boarding_stop || '—'}</td>
                <td>{formatDateTime(row.incident_time)}</td>
                <td>{t(`categories.${row.category}.title`, {}, row.category)}</td>
                <td>
                  <StatusBadge status={row.priority} />
                </td>
                <td>
                  <StatusBadge status={row.status} />
                </td>
                <td>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => handleOpenCase(row.tracking_code, 'details')}
                  >
                    {t('officer.inspectBtn')}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  const renderFiltersAndQueue = (rowsToDisplay) => (
    <Card
      title={t('officer.queueTitle', { count: rowsToDisplay.length })}
      headerActions={
        <Button type="button" size="sm" variant="secondary" onClick={loadQueue}>
          <RefreshCw size={14} aria-hidden="true" />
          <span>{t('common.refresh')}</span>
        </Button>
      }
    >
      <div className="filter-bar">
        <Dropdown
          id="off-filter-status"
          label={t('officer.filterStatusLabel')}
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          placeholder={t('common.all')}
          options={[
            { value: 'assigned', label: t('statuses.assigned') },
            { value: 'under_review', label: t('statuses.under_review') },
            { value: 'investigation', label: t('statuses.investigation') },
            { value: 'action_taken', label: t('statuses.action_taken') },
            { value: 'resolved', label: t('statuses.resolved') },
            { value: 'rejected', label: t('statuses.rejected') },
            { value: 'urgent', label: t('statuses.urgent') },
          ]}
        />
        <Dropdown
          id="off-filter-category"
          label={t('officer.filterCategoryLabel')}
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          placeholder={t('common.all')}
          options={categoryOptions}
        />
        <Input
          id="off-filter-search"
          label={t('officer.filterSearchLabel')}
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder={t('officer.filterSearchPlaceholder')}
        />
      </div>
      {renderQueueTable(
        rowsToDisplay,
        queue.length === 0 ? t('officer.emptyAssigned') : t('officer.emptyFiltered')
      )}
    </Card>
  );

  const renderCaseSelector = () => (
    <Card>
      <Dropdown
        id="officer-case-selector"
        label={t('officer.casePanel.selectComplaintLabel')}
        value={selectedCode}
        onChange={(e) => setSelectedCode(e.target.value)}
        placeholder=""
        options={queue.map((row) => ({
          value: row.tracking_code,
          label: `${row.tracking_code} — ${row.route_number || '—'} (${t(`statuses.${row.status}`, {}, row.status)})`,
        }))}
      />
    </Card>
  );

  return (
    <div className="off-shell">
      <div className="off-mobile-bar">
        <strong>{t('officer.portalTitle')}</strong>
        <button type="button" className="off-mobile-btn" onClick={() => setMobileMenuOpen(true)}>
          <Menu size={16} aria-hidden="true" />
          <span>{t('officer.menuBtn')}</span>
        </button>
      </div>

      <aside className="off-sidebar off-sidebar--desktop">{renderSidebarContent()}</aside>

      {mobileMenuOpen && (
        <div className="off-drawer-backdrop" onClick={() => setMobileMenuOpen(false)}>
          <aside className="off-sidebar off-sidebar--mobile" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="off-mobile-btn"
                aria-label={t('common.close')}
                onClick={() => setMobileMenuOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      <main className="off-workspace">
        <div className="stack-gap">
          {loading && !metrics && <Alert variant="info">{t('officer.loading')}</Alert>}
          {error && (
            <Alert variant="danger" title={t('officer.errorTitle')}>
              {error}
            </Alert>
          )}

          {activeTab === 'overview' && (
            <>
              <PageHeader
                eyebrow={t('officer.eyebrow')}
                title={t('officer.title')}
                subtitle={t('officer.subtitle')}
                actions={
                  <a href="/api/v1/officer/report?format=csv" download="officer-grievance-report.csv" style={{ textDecoration: 'none' }}>
                    <Button type="button" size="sm" variant="outline" leftIcon={<Download size={15} />}>
                      {t('grievance.generateReportBtn')}
                    </Button>
                  </a>
                }
              />
              <div className="off-kpi-grid">
                <StatCard
                  label={t('officer.kpi.assignedComplaints')}
                  value={computedMetrics.assigned_complaints}
                  icon={ListChecks}
                />
                <StatCard
                  label={t('officer.kpi.newAssignments')}
                  value={computedMetrics.new_assignments}
                  icon={FolderOpen}
                />
                <StatCard
                  label={t('officer.kpi.investigationInProgress')}
                  value={computedMetrics.investigation_count}
                  icon={FileSearch}
                />
                <StatCard
                  label={t('officer.kpi.actionTaken')}
                  value={computedMetrics.action_taken_count}
                  icon={ClipboardCheck}
                />
                <StatCard
                  label={t('officer.kpi.resolvedCases')}
                  value={computedMetrics.resolved_count}
                  icon={CheckCircle2}
                />
                <StatCard
                  label={t('officer.kpi.pendingCases')}
                  value={computedMetrics.pending_count}
                  icon={Clock}
                />
              </div>
              {renderFiltersAndQueue(filteredQueue)}
            </>
          )}

          {activeTab === 'assigned' && (
            <>
              <PageHeader
                eyebrow={t('officer.eyebrow')}
                title={t('officer.nav.assigned')}
                subtitle={t('officer.subtitle')}
              />
              {renderFiltersAndQueue(filteredQueue)}
            </>
          )}

          {(activeTab === 'details' || activeTab === 'notes' || activeTab === 'status_updates') && (
            <>
              <PageHeader
                eyebrow={t('officer.eyebrow')}
                title={
                  activeTab === 'notes'
                    ? t('officer.notesSectionTitle')
                    : activeTab === 'status_updates'
                      ? t('officer.statusSectionTitle')
                      : t('officer.nav.details')
                }
                subtitle={
                  activeTab === 'notes'
                    ? t('officer.notesSectionSubtitle')
                    : activeTab === 'status_updates'
                      ? t('officer.statusSectionSubtitle')
                      : t('officer.casePanel.selectHint')
                }
              />
              {queue.length > 0 && renderCaseSelector()}
              <OfficerCasePanel
                detail={caseDetail}
                loading={caseLoading}
                mode={activeTab}
                onRefreshCase={loadCaseDetail}
                onRefreshQueue={loadQueue}
                onToast={showToast}
                formatDateTime={formatDateTime}
              />
            </>
          )}

          {activeTab === 'evidence' && (
            <>
              <PageHeader
                eyebrow={t('officer.eyebrow')}
                title={t('officer.evidenceSectionTitle')}
                subtitle={t('officer.evidenceSectionSubtitle')}
              />
              {evidenceLoading ? (
                <Card>
                  <p className="muted-copy">{t('officer.loading')}</p>
                </Card>
              ) : evidenceItems.length === 0 ? (
                <EmptyStateIllustration
                  title={t('officer.evidenceSectionTitle')}
                  description={t('officer.evidenceEmpty')}
                />
              ) : (
                <Card title={t('officer.evidenceSectionTitle')}>
                  <ProtectedEvidenceGallery evidence={evidenceItems} formatDateTime={formatDateTime} />
                </Card>
              )}
            </>
          )}

          {activeTab === 'completed' && (
            <>
              <PageHeader
                eyebrow={t('officer.eyebrow')}
                title={t('officer.completedSectionTitle')}
                subtitle={t('officer.completedSectionSubtitle')}
              />
              <Card title={`${t('officer.completedSectionTitle')} (${completedCases.length})`}>
                {renderQueueTable(completedCases, t('officer.completedEmpty'))}
              </Card>
            </>
          )}

          {activeTab === 'profile' && (
            <>
              <PageHeader
                eyebrow={t('officer.eyebrow')}
                title={t('officer.profileSectionTitle')}
                subtitle={t('officer.profileSectionSubtitle')}
              />
              <div className="off-kpi-grid">
                <StatCard
                  label={t('officer.kpi.assignedComplaints')}
                  value={(profileMetrics || computedMetrics).assigned_complaints}
                  icon={ListChecks}
                />
                <StatCard
                  label={t('officer.kpi.investigationInProgress')}
                  value={(profileMetrics || computedMetrics).investigation_count}
                  icon={FileSearch}
                />
                <StatCard
                  label={t('officer.kpi.resolvedCases')}
                  value={(profileMetrics || computedMetrics).resolved_count}
                  icon={CheckCircle2}
                />
              </div>
              <Card title={t('officer.profileSectionTitle')}>
                <dl className="off-detail-kv" style={{ marginBottom: 'var(--space-4)' }}>
                  <div>
                    <dt>{t('officer.profileIdLabel')}</dt>
                    <dd>{profile?.officer_identifier || officerInfo?.officer_identifier || '—'}</dd>
                  </div>
                  <div>
                    <dt>{t('officer.profileDepotLabel')}</dt>
                    <dd>{profile?.depot_code || officerInfo?.depot_code || '—'}</dd>
                  </div>
                  <div>
                    <dt>{t('officer.profileEmailLabel')}</dt>
                    <dd>{profile?.email || user?.email || '—'}</dd>
                  </div>
                  <div>
                    <dt>{t('officer.profilePhoneLabel')}</dt>
                    <dd>{profile?.phone || user?.phone || '—'}</dd>
                  </div>
                </dl>
                <form className="stack-gap" onSubmit={handleSaveProfile}>
                  <Input
                    id="officer-profile-name"
                    label={t('officer.profileNameLabel')}
                    value={profileName}
                    onChange={(e) => setProfileName(e.target.value)}
                    required
                  />
                  <Dropdown
                    id="officer-profile-lang"
                    label={t('officer.profileLangLabel')}
                    value={profileLang}
                    onChange={(e) => setProfileLang(e.target.value)}
                    placeholder=""
                    options={[
                      { value: 'en', label: 'English' },
                      { value: 'ta', label: 'தமிழ் (Tamil)' },
                    ]}
                  />
                  <Button type="submit" loading={profileSaving}>
                    {t('officer.saveProfileBtn')}
                  </Button>
                </form>
              </Card>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
