import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  FileCheck2,
  FileText,
  FolderKanban,
  GitCompare,
  History,
  Inbox,
  LayoutDashboard,
  MapPin,
  Menu,
  Search,
  Settings,
  ShieldCheck,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { LoadingState } from '../components/common/LoadingState';
import { ErrorState } from '../components/common/ErrorState';
import { AdminAnalyticsPanel } from '../components/admin/AdminAnalyticsPanel';
import { AdminComplaintModal } from '../components/admin/AdminComplaintModal';
import { AdminRecurrencePanel } from '../components/admin/AdminRecurrencePanel';
import { ProtectedEvidenceGallery } from '../components/evidence/ProtectedEvidenceGallery';
import {
  Alert,
  Button,
  Card,
  Dropdown,
  Input,
  Modal,
  PasswordInput,
  StatCard,
  StatusBadge,
  Table,
} from '../components/ui';
import { COMPLAINT_STATUS_IDS, LEGACY_AND_ALL_CATEGORY_IDS } from '../data/homepageContent';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { translateApiError } from '../i18n/errorTranslator';
import { useTranslation } from '../i18n/useTranslation';
import { dashboardService } from '../services/dashboardService';
import './AdminDashboardPage.css';

export function AdminDashboardPage() {
  const { user } = useAuth();
  const { language, t } = useTranslation();
  const { showToast } = useToast();

  const [activeSection, setActiveSection] = useState('overview');
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [overview, setOverview] = useState(null);
  const [users, setUsers] = useState([]);
  const [officersData, setOfficersData] = useState({ officers: [], assignments: [] });
  const [districts, setDistricts] = useState([]);
  const [evidenceQueue, setEvidenceQueue] = useState([]);
  const [auditLogs, setAuditLogs] = useState([]);
  const [settingsForm, setSettingsForm] = useState({
    sla_overdue_days: '7',
    max_evidence_files: '5',
    require_rejection_reason: true,
    allow_anonymous_complaints: true,
  });

  const [complaints, setComplaints] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, page_size: 10, total: 0, total_pages: 1 });
  const [filters, setFilters] = useState({
    q: '',
    status: '',
    category: '',
    district: '',
    date_from: '',
    date_to: '',
    overdue_only: false,
  });
  const [complaintsLoading, setComplaintsLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [errorObj, setErrorObj] = useState(null);
  const [categoryBreakdownFilter, setCategoryBreakdownFilter] = useState('');
  const [auditActionFilter, setAuditActionFilter] = useState('');

  const [manageCode, setManageCode] = useState(null);
  const [pendingRoleChange, setPendingRoleChange] = useState(null);
  const [pendingSettingsConfirm, setPendingSettingsConfirm] = useState(false);

  const [newUserForm, setNewUserForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    role: 'officer',
    depot_code: '',
    password: '',
  });
  const [creatingUser, setCreatingUser] = useState(false);

  const [quickAssign, setQuickAssign] = useState({ tracking_code: '', officer_id: '' });
  const [confirmQuickAssign, setConfirmQuickAssign] = useState(false);
  const [escalatingOverdue, setEscalatingOverdue] = useState(false);
  const [savingAction, setSavingAction] = useState(false);

  const formatDateTime = useCallback(
    (isoValue) => {
      if (!isoValue) return '-';
      const dt = new Date(isoValue);
      if (Number.isNaN(dt.getTime())) return String(isoValue);
      return dt.toLocaleString(language === 'ta' ? 'ta-IN' : 'en-IN', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    },
    [language]
  );

  const loadComplaintsPage = useCallback(
    (page = 1, customFilters = null) => {
      const f = customFilters || filters;
      setComplaintsLoading(true);
      dashboardService
        .listAdminComplaints({
          q: f.q,
          status: f.status,
          category: f.category,
          district: f.district,
          date_from: f.date_from,
          date_to: f.date_to,
          overdue_only: f.overdue_only ? '1' : '',
          page,
          page_size: 10,
        })
        .then((res) => {
          setComplaints(res.data?.complaints || []);
          setPagination(res.data?.pagination || { page: 1, page_size: 10, total: 0, total_pages: 1 });
        })
        .catch(() => {
          // Keep table usable when overview succeeds on lightweight mocks
        })
        .finally(() => setComplaintsLoading(false));
    },
    [filters]
  );

  const loadAllAdminData = useCallback(() => {
    setLoading(true);
    setErrorObj(null);
    Promise.all([
      dashboardService.getAdminOverview(),
      dashboardService.listUsers().catch(() => ({ data: { users: [] } })),
      dashboardService.listOfficers().catch(() => ({ data: { officers: [], assignments: [] } })),
      dashboardService.listAdminDistricts().catch(() => ({ data: { districts: [] } })),
      dashboardService.listAdminEvidence().catch(() => ({ data: { evidence: [] } })),
      dashboardService.listAuditLogs().catch(() => ({ data: { audit_logs: [] } })),
      dashboardService.getAdminSettings().catch(() => ({ data: { settings: null } })),
      dashboardService.listAdminComplaints({ page: 1, page_size: 10 }).catch(() => ({
        data: { complaints: [], pagination: { page: 1, page_size: 10, total: 0, total_pages: 1 } },
      })),
    ])
      .then(([ovRes, usrRes, offRes, distRes, evRes, audRes, setRes, compRes]) => {
        setOverview(ovRes.data);
        setUsers(usrRes.data?.users || []);
        setOfficersData({
          officers: offRes.data?.officers || [],
          assignments: offRes.data?.assignments || [],
        });
        setDistricts(distRes.data?.districts || []);
        setEvidenceQueue(evRes.data?.evidence || []);
        setAuditLogs(audRes.data?.audit_logs || []);
        if (setRes.data?.settings) {
          const s = setRes.data.settings;
          setSettingsForm({
            sla_overdue_days: String(s.sla_overdue_days || '7'),
            max_evidence_files: String(s.max_evidence_files || '5'),
            require_rejection_reason: s.require_rejection_reason !== '0',
            allow_anonymous_complaints: s.allow_anonymous_complaints !== '0',
          });
        }
        setComplaints(compRes.data?.complaints || []);
        setPagination(compRes.data?.pagination || { page: 1, page_size: 10, total: 0, total_pages: 1 });
      })
      .catch((err) => setErrorObj(err))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadAllAdminData();
  }, [loadAllAdminData]);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const handleSelectSection = (key) => {
    setActiveSection(key);
    setDrawerOpen(false);
    if (key === 'new_complaints') {
      const nextFilters = { ...filters, status: 'new' };
      setFilters(nextFilters);
      loadComplaintsPage(1, nextFilters);
    } else if (key === 'complaints' && filters.status === 'new') {
      const nextFilters = { ...filters, status: '' };
      setFilters(nextFilters);
      loadComplaintsPage(1, nextFilters);
    }
  };

  const handleApplyFilters = (event) => {
    event?.preventDefault?.();
    loadComplaintsPage(1, filters);
  };

  const handleResetFilters = () => {
    const clean = {
      q: '',
      status: activeSection === 'new_complaints' ? 'new' : '',
      category: '',
      district: '',
      date_from: '',
      date_to: '',
      overdue_only: false,
    };
    setFilters(clean);
    loadComplaintsPage(1, clean);
  };

  const handleCreateUser = async (event) => {
    event.preventDefault();
    setCreatingUser(true);
    try {
      const res = await dashboardService.createUser(newUserForm);
      setUsers((prev) => [res.data.user, ...prev]);
      setNewUserForm({ full_name: '', email: '', phone: '', role: 'officer', depot_code: '', password: '' });
      showToast({
        variant: 'success',
        title: t('admin.userCreatedTitle'),
        message: t('admin.userCreatedMsg', { role: t(`roles.${res.data.user.role}`) }),
      });
      loadAllAdminData();
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('admin.userErrorTitle'),
        message: translateApiError(err, t),
      });
    } finally {
      setCreatingUser(false);
    }
  };

  const confirmRoleUpdate = async () => {
    if (!pendingRoleChange) return;
    setSavingAction(true);
    try {
      const { userId, nextRole } = pendingRoleChange;
      await dashboardService.updateUserRole(userId, { role: nextRole });
      setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, role: nextRole } : u)));
      showToast({
        variant: 'success',
        title: t('admin.roleUpdatedTitle'),
        message: t('admin.roleUpdatedMsg', { role: t(`roles.${nextRole}`) }),
      });
      setPendingRoleChange(null);
      loadAllAdminData();
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('admin.userErrorTitle'),
        message: translateApiError(err, t),
      });
    } finally {
      setSavingAction(false);
    }
  };

  const executeQuickAssign = async () => {
    if (!quickAssign.tracking_code || !quickAssign.officer_id) return;
    setSavingAction(true);
    try {
      await dashboardService.assignComplaintOfficer(quickAssign.tracking_code, {
        officer_id: Number(quickAssign.officer_id),
      });
      showToast({
        variant: 'success',
        title: t('admin.assignSuccessTitle'),
        message: t('admin.assignSuccessBody', { code: quickAssign.tracking_code }),
      });
      setQuickAssign({ tracking_code: '', officer_id: '' });
      setConfirmQuickAssign(false);
      loadAllAdminData();
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('admin.userErrorTitle'),
        message: translateApiError(err, t),
      });
    } finally {
      setSavingAction(false);
    }
  };

  const executeSaveSettings = async () => {
    setSavingAction(true);
    try {
      await dashboardService.updateAdminSettings({
        sla_overdue_days: Number(settingsForm.sla_overdue_days),
        max_evidence_files: Number(settingsForm.max_evidence_files),
        require_rejection_reason: settingsForm.require_rejection_reason,
        allow_anonymous_complaints: settingsForm.allow_anonymous_complaints,
      });
      showToast({
        variant: 'success',
        title: t('admin.settingsSavedTitle'),
        message: t('admin.settingsSavedBody'),
      });
      setPendingSettingsConfirm(false);
      loadAllAdminData();
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('admin.userErrorTitle'),
        message: translateApiError(err, t),
      });
    } finally {
      setSavingAction(false);
    }
  };

  const handleEscalateOverdue = async () => {
    setEscalatingOverdue(true);
    try {
      const res = await dashboardService.escalateAdminOverdue({});
      const count = res?.data?.escalated_count ?? 0;
      showToast({
        variant: 'info',
        title: t('grievance.escalateOverdueBtn'),
        message: res?.message || `${count} overdue complaint(s) processed.`,
      });
      loadAllAdminData();
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('admin.userErrorTitle'),
        message: translateApiError(err, t),
      });
    } finally {
      setEscalatingOverdue(false);
    }
  };

  const handleDownloadSanitizedCsv = () => {
    // Only non-personal operational summary fields are exported
    const headers = ['Complaint_ID', 'Category', 'Route', 'District', 'Status', 'Priority', 'Created_At'];
    const lines = [headers.join(',')];
    complaints.forEach((c) => {
      const vals = [
        c.tracking_code,
        c.category,
        c.route_number,
        c.district || '-',
        c.status,
        c.priority,
        c.created_at || '',
      ].map((v) => `"${String(v).replace(/"/g, '""')}"`);
      lines.push(vals.join(','));
    });
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `wbr-summary-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredCategories = useMemo(() => {
    const rows = overview?.by_category || [];
    if (!categoryBreakdownFilter) return rows;
    return rows.filter((row) => row.category === categoryBreakdownFilter);
  }, [overview, categoryBreakdownFilter]);

  const filteredAuditLogs = useMemo(() => {
    if (!auditActionFilter) return auditLogs;
    return auditLogs.filter((l) => (l.action_type || '').toUpperCase() === auditActionFilter);
  }, [auditLogs, auditActionFilter]);

  if (loading) return <LoadingState message={t('admin.loading')} />;
  if (errorObj) {
    return (
      <ErrorState
        title={t('admin.errorTitle')}
        message={translateApiError(errorObj, t)}
        onRetry={loadAllAdminData}
      />
    );
  }

  const metrics = overview?.metrics || {};
  const categoryOptions = LEGACY_AND_ALL_CATEGORY_IDS.map((id) => ({
    value: id,
    label: t(`categories.${id}.title`),
  }));
  const statusOptions = [
    { value: 'new', label: t('admin.newComplaints') },
    ...COMPLAINT_STATUS_IDS.map((id) => ({ value: id, label: t(`statuses.${id}`) })),
  ];
  const districtOptions = districts.map((d) => ({ value: d.district, label: d.district }));
  const roleOptions = [
    { value: 'citizen', label: t('roles.citizen') },
    { value: 'officer', label: t('roles.officer') },
    { value: 'admin', label: t('roles.admin') },
  ];

  const sidebarItems = [
    { key: 'overview', label: t('admin.sections.overview'), icon: LayoutDashboard },
    { key: 'complaints', label: t('admin.sections.complaints'), icon: ClipboardList },
    { key: 'new_complaints', label: t('admin.sections.newComplaints'), icon: Inbox },
    { key: 'categories', label: t('admin.sections.categories'), icon: FolderKanban },
    { key: 'districts', label: t('admin.sections.districts'), icon: MapPin },
    { key: 'officers', label: t('admin.sections.officers'), icon: UserCheck },
    { key: 'evidence', label: t('admin.sections.evidence'), icon: FileCheck2 },
    { key: 'analytics', label: t('admin.sections.analytics'), icon: BarChart3 },
    { key: 'recurrence', label: t('admin.sections.recurrence'), icon: GitCompare },
    { key: 'reports', label: t('admin.sections.reports'), icon: FileText },
    { key: 'users', label: t('admin.sections.users'), icon: Users },
    { key: 'audit', label: t('admin.sections.audit'), icon: History },
    { key: 'settings', label: t('admin.sections.settings'), icon: Settings },
  ];

  const renderSidebarNav = () => (
    <nav className="adm-nav" aria-label={t('admin.sidebarLabel')}>
      {sidebarItems.map((item) => {
        const Icon = item.icon;
        const active = activeSection === item.key;
        return (
          <button
            key={item.key}
            type="button"
            className={`adm-nav__btn ${active ? 'adm-nav__btn--active' : ''}`}
            aria-current={active ? 'page' : undefined}
            onClick={() => handleSelectSection(item.key)}
          >
            <Icon size={17} aria-hidden="true" />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  const renderComplaintManagementSection = (titleText) => (
    <Card title={titleText} subtitle={t('admin.complaintsSubtitle', { count: pagination.total })}>
      <div className="stack-md">
        <form onSubmit={handleApplyFilters} className="stack-md">
          <div className="adm-filter-grid">
            <Input
              label={t('admin.searchIdLabel')}
              value={filters.q}
              onChange={(e) => setFilters((p) => ({ ...p, q: e.target.value }))}
              placeholder={t('admin.searchIdPlaceholder')}
            />
            <Dropdown
              label={t('officer.filterStatusLabel')}
              value={filters.status}
              onChange={(e) => setFilters((p) => ({ ...p, status: e.target.value }))}
              options={statusOptions}
              placeholder={t('common.all')}
            />
            <Dropdown
              label={t('officer.filterCategoryLabel')}
              value={filters.category}
              onChange={(e) => setFilters((p) => ({ ...p, category: e.target.value }))}
              options={categoryOptions}
              placeholder={t('common.all')}
            />
            <Dropdown
              label={t('passenger.colDistrict')}
              value={filters.district}
              onChange={(e) => setFilters((p) => ({ ...p, district: e.target.value }))}
              options={districtOptions}
              placeholder={t('common.all')}
            />
            <Input
              label={t('admin.dateFromLabel')}
              type="date"
              value={filters.date_from}
              onChange={(e) => setFilters((p) => ({ ...p, date_from: e.target.value }))}
            />
            <Input
              label={t('admin.dateToLabel')}
              type="date"
              value={filters.date_to}
              onChange={(e) => setFilters((p) => ({ ...p, date_to: e.target.value }))}
            />
          </div>
          <div className="cluster" style={{ justifyContent: 'space-between' }}>
            <label className="auth-checkbox">
              <input
                type="checkbox"
                checked={filters.overdue_only}
                onChange={(e) => setFilters((p) => ({ ...p, overdue_only: e.target.checked }))}
              />
              <span>{t('admin.overdueOnlyLabel')}</span>
            </label>
            <div className="cluster">
              <Button type="submit" size="sm" variant="primary" leftIcon={<Search size={15} />}>
                {t('admin.applyFiltersBtn')}
              </Button>
              <Button type="button" size="sm" variant="outline" onClick={handleResetFilters}>
                {t('admin.resetFiltersBtn')}
              </Button>
            </div>
          </div>
        </form>

        <Table
          caption={titleText}
          columns={[
            { key: 'tracking_code', header: t('officer.colTracking') },
            {
              key: 'category',
              header: t('officer.colCategory'),
              render: (r) => t(`categories.${r.category}.title`),
            },
            { key: 'route_number', header: t('officer.colRoute') },
            { key: 'district', header: t('passenger.colDistrict'), render: (r) => r.district || '-' },
            {
              key: 'assigned_officer_identifier',
              header: t('admin.colAssignedOfficer'),
              render: (r) => r.assigned_officer_identifier || t('admin.unassignedLabel'),
            },
            {
              key: 'status',
              header: t('officer.colStatus'),
              render: (r) => (
                <div className="cluster">
                  <StatusBadge status={r.status} />
                  {r.is_overdue && <StatusBadge status="urgent" label={t('admin.overdueBadge')} />}
                </div>
              ),
            },
            {
              key: 'actions',
              header: t('admin.colManage'),
              render: (r) => (
                <Button type="button" size="sm" variant="outline" onClick={() => setManageCode(r.tracking_code)}>
                  {t('admin.manageBtn')}
                </Button>
              ),
            },
          ]}
          data={complaints}
          rowKey="tracking_code"
          emptyMessage={complaintsLoading ? t('admin.loading') : t('officer.emptyFiltered')}
        />

        <div className="adm-pagination">
          <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)' }}>
            {t('admin.paginationLabel', {
              page: pagination.page,
              totalPages: pagination.total_pages,
              total: pagination.total,
            })}
          </span>
          <div className="cluster">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pagination.page <= 1 || complaintsLoading}
              onClick={() => loadComplaintsPage(pagination.page - 1)}
            >
              {t('admin.prevPageBtn')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={pagination.page >= pagination.total_pages || complaintsLoading}
              onClick={() => loadComplaintsPage(pagination.page + 1)}
            >
              {t('admin.nextPageBtn')}
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );

  return (
    <div className="adm-shell">
      <div className="adm-mobile-bar">
        <button
          type="button"
          className="adm-mobile-btn"
          onClick={() => setDrawerOpen(true)}
          aria-expanded={drawerOpen}
          aria-controls="admin-mobile-sidebar"
        >
          <Menu size={18} aria-hidden="true" />
          <span>{t('admin.sidebarMenuBtn')}</span>
        </button>
        <span style={{ fontSize: 'var(--text-sm)', fontWeight: 700 }}>{user?.full_name}</span>
      </div>

      <aside className="adm-sidebar adm-sidebar--desktop" aria-label={t('admin.sidebarLabel')}>
        <div className="adm-sidebar__badge">
          <strong>{user?.full_name || t('roles.admin')}</strong>
          <span>{t('roles.admin')}</span>
        </div>
        {renderSidebarNav()}
      </aside>

      {drawerOpen && (
        <div
          className="adm-drawer-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <aside
            id="admin-mobile-sidebar"
            className="adm-sidebar adm-sidebar--mobile"
            role="dialog"
            aria-modal="true"
            aria-label={t('admin.sidebarLabel')}
          >
            <div className="cluster" style={{ justifyContent: 'space-between' }}>
              <strong>{t('admin.sidebarLabel')}</strong>
              <button
                type="button"
                className="adm-mobile-btn"
                onClick={() => setDrawerOpen(false)}
                aria-label={t('nav.closeMenu')}
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>
            {renderSidebarNav()}
          </aside>
        </div>
      )}

      <div className="adm-workspace stack-lg">
        <PageHeader
          eyebrow={t('admin.eyebrow')}
          title={t('admin.title')}
          subtitle={t('admin.subtitle')}
          actions={
            <div className="cluster" style={{ flexWrap: 'wrap', gap: '0.5rem' }}>
              <Button
                type="button"
                size="sm"
                variant="danger"
                loading={escalatingOverdue}
                leftIcon={<AlertTriangle size={15} />}
                onClick={handleEscalateOverdue}
              >
                {t('grievance.escalateOverdueBtn')}
              </Button>
              <a href="/api/v1/admin/reports/summary?format=csv" download="government-grievance-report.csv" style={{ textDecoration: 'none' }}>
                <Button type="button" size="sm" variant="outline" leftIcon={<Download size={15} />}>
                  {t('grievance.generateReportBtn')}
                </Button>
              </a>
            </div>
          }
        />

        {/* OVERVIEW SECTION */}
        {activeSection === 'overview' && (
          <div className="stack-lg">
            <div className="adm-kpi-grid">
              <StatCard label={t('admin.totalComplaints')} value={metrics.total_complaints ?? 0} icon={ClipboardList} />
              <StatCard label={t('admin.newComplaints')} value={metrics.new_complaints ?? 0} icon={Inbox} trendTone="accent" />
              <StatCard label={t('admin.underReviewCases')} value={metrics.under_review_count ?? 0} icon={Clock} />
              <StatCard label={t('admin.assignedCases')} value={metrics.assigned_count ?? 0} icon={UserCheck} />
              <StatCard label={t('admin.resolvedCases')} value={metrics.resolved_count ?? 0} icon={CheckCircle2} />
              <StatCard label={t('admin.overdueCases')} value={metrics.overdue_count ?? 0} icon={AlertTriangle} trendTone="danger" />
            </div>

            {renderComplaintManagementSection(t('admin.recentComplaintsTitle'))}
          </div>
        )}

        {/* ALL COMPLAINTS & NEW COMPLAINTS */}
        {(activeSection === 'complaints' || activeSection === 'new_complaints') &&
          renderComplaintManagementSection(
            activeSection === 'new_complaints'
              ? t('admin.sections.newComplaints')
              : t('admin.sections.complaints')
          )}

        {/* COMPLAINT CATEGORIES */}
        {activeSection === 'categories' && (
          <Card title={t('admin.breakdownTitle')}>
            <div className="stack-md">
              <div style={{ maxWidth: '320px' }}>
                <Dropdown
                  label={t('admin.filterCategoryLabel')}
                  value={categoryBreakdownFilter}
                  onChange={(e) => setCategoryBreakdownFilter(e.target.value)}
                  options={categoryOptions}
                  placeholder={t('common.all')}
                />
              </div>
              <Table
                caption={t('admin.tableCaption')}
                columns={[
                  {
                    key: 'category',
                    header: t('admin.colCategory'),
                    render: (r) => t(`categories.${r.category}.title`),
                  },
                  { key: 'count', header: t('admin.colTotalReports'), align: 'right' },
                ]}
                data={filteredCategories}
                rowKey="category"
              />
            </div>
          </Card>
        )}

        {/* DISTRICT MANAGEMENT */}
        {activeSection === 'districts' && (
          <Card title={t('admin.sections.districts')} subtitle={t('admin.districtsSubtitle')}>
            <Table
              caption={t('admin.sections.districts')}
              columns={[
                { key: 'district', header: t('passenger.colDistrict') },
                { key: 'total_complaints', header: t('admin.colTotalReports'), align: 'right' },
                { key: 'resolved_count', header: t('admin.resolvedCases'), align: 'right' },
                { key: 'mapped_stops', header: t('admin.colMappedStops'), align: 'right' },
                {
                  key: 'actions',
                  header: t('admin.colManage'),
                  render: (r) => (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        const next = { ...filters, district: r.district };
                        setFilters(next);
                        setActiveSection('complaints');
                        loadComplaintsPage(1, next);
                      }}
                    >
                      {t('admin.viewDistrictCasesBtn')}
                    </Button>
                  ),
                },
              ]}
              data={districts}
              rowKey="district"
            />
          </Card>
        )}

        {/* OFFICER MANAGEMENT & ASSIGNMENT */}
        {activeSection === 'officers' && (
          <div className="stack-lg">
            <Card title={t('admin.quickAssignTitle')} subtitle={t('admin.quickAssignSubtitle')}>
              <div className="grid-3" style={{ alignItems: 'flex-end' }}>
                <Dropdown
                  label={t('officer.colTracking')}
                  value={quickAssign.tracking_code}
                  onChange={(e) => setQuickAssign((p) => ({ ...p, tracking_code: e.target.value }))}
                  options={complaints.map((c) => ({
                    value: c.tracking_code,
                    label: `${c.tracking_code} (${c.route_number})`,
                  }))}
                  placeholder={t('admin.selectComplaintPlaceholder')}
                />
                <Dropdown
                  label={t('admin.selectOfficerLabel')}
                  value={quickAssign.officer_id}
                  onChange={(e) => setQuickAssign((p) => ({ ...p, officer_id: e.target.value }))}
                  options={officersData.officers
                    .filter((o) => o.is_active)
                    .map((o) => ({ value: String(o.id), label: `${o.officer_identifier} — ${o.full_name}` }))}
                  placeholder={t('admin.selectOfficerPlaceholder')}
                />
                <Button
                  type="button"
                  variant="primary"
                  disabled={!quickAssign.tracking_code || !quickAssign.officer_id}
                  onClick={() => setConfirmQuickAssign(true)}
                >
                  {t('admin.assignConfirmBtn')}
                </Button>
              </div>
            </Card>

            <Card title={t('admin.officersDirectoryTitle')}>
              <Table
                caption={t('admin.officersDirectoryTitle')}
                columns={[
                  { key: 'officer_identifier', header: t('admin.colOfficerId') },
                  { key: 'full_name', header: t('auth.fullNameLabel') },
                  { key: 'depot_code', header: t('admin.depotCodeLabel'), render: (r) => r.depot_code || '-' },
                  { key: 'assigned_count', header: t('admin.colWorkload'), align: 'right' },
                ]}
                data={officersData.officers}
                rowKey="id"
              />
            </Card>

            <Card title={t('admin.assignmentsTableTitle')}>
              <Table
                caption={t('admin.assignmentsTableTitle')}
                columns={[
                  { key: 'officer_identifier', header: t('admin.colOfficerId') },
                  { key: 'tracking_code', header: t('admin.colAssignedComplaint') },
                  {
                    key: 'assigned_at',
                    header: t('admin.colAssignmentDate'),
                    render: (r) => formatDateTime(r.assigned_at),
                  },
                  {
                    key: 'status',
                    header: t('officer.colStatus'),
                    render: (r) => <StatusBadge status={r.status} />,
                  },
                ]}
                data={officersData.assignments}
                rowKey={(r) => `${r.officer_id}-${r.tracking_code}`}
              />
            </Card>
          </div>
        )}

        {/* EVIDENCE REVIEW */}
        {activeSection === 'evidence' && (
          <Card title={t('admin.sections.evidence')} subtitle={t('admin.evidenceReviewSubtitle')}>
            {evidenceQueue.length === 0 ? (
              <Alert variant="info" title={t('passenger.details.noEvidenceTitle')}>
                {t('passenger.details.noEvidenceBody')}
              </Alert>
            ) : (
              <ProtectedEvidenceGallery evidence={evidenceQueue} formatDateTime={formatDateTime} />
            )}
          </Card>
        )}

        {/* ANALYTICS */}
        {activeSection === 'analytics' && <AdminAnalyticsPanel overview={overview} />}

        {/* RECURRENCE DETECTION */}
        {activeSection === 'recurrence' && (
          <AdminRecurrencePanel
            onInspectComplaint={(code) => setManageCode(code)}
            formatDateTime={formatDateTime}
          />
        )}

        {/* REPORTS */}
        {activeSection === 'reports' && (
          <Card
            title={t('admin.sections.reports')}
            subtitle={t('admin.reportsSubtitle')}
            headerActions={
              <Button
                type="button"
                size="sm"
                variant="primary"
                leftIcon={<Download size={15} />}
                onClick={handleDownloadSanitizedCsv}
              >
                {t('admin.exportCsvBtn')}
              </Button>
            }
          >
            <div className="stack-md">
              <Alert variant="info" title={t('admin.privacyNoticeTitle')}>
                {t('admin.privacyNoticeBody')}
              </Alert>
              <AdminAnalyticsPanel overview={overview} />
            </div>
          </Card>
        )}

        {/* USER MANAGEMENT */}
        {activeSection === 'users' && (
          <div className="grid-2">
            <Card title={t('admin.createStaffTitle')} subtitle={t('admin.createStaffSubtitle')}>
              <form onSubmit={handleCreateUser} className="stack-md" noValidate>
                <Input
                  label={t('auth.fullNameLabel')}
                  value={newUserForm.full_name}
                  onChange={(e) => setNewUserForm((p) => ({ ...p, full_name: e.target.value }))}
                  required
                />
                <Input
                  label={t('auth.emailLabel')}
                  type="email"
                  value={newUserForm.email}
                  onChange={(e) => setNewUserForm((p) => ({ ...p, email: e.target.value }))}
                />
                <Input
                  label={t('auth.phoneLabel')}
                  type="tel"
                  value={newUserForm.phone}
                  onChange={(e) => setNewUserForm((p) => ({ ...p, phone: e.target.value }))}
                />
                <Dropdown
                  label={t('auth.roleLabel')}
                  value={newUserForm.role}
                  onChange={(e) => setNewUserForm((p) => ({ ...p, role: e.target.value }))}
                  options={roleOptions}
                  required
                />
                <Input
                  label={t('admin.depotCodeLabel')}
                  value={newUserForm.depot_code}
                  onChange={(e) => setNewUserForm((p) => ({ ...p, depot_code: e.target.value }))}
                  placeholder="e.g. TBM-04"
                />
                <PasswordInput
                  label={t('auth.passwordLabel')}
                  value={newUserForm.password}
                  onChange={(e) => setNewUserForm((p) => ({ ...p, password: e.target.value }))}
                  required
                />
                <Button type="submit" variant="primary" loading={creatingUser}>
                  {t('admin.createUserBtn')}
                </Button>
              </form>
            </Card>

            <Card title={t('admin.usersTableTitle')} subtitle={t('admin.usersTableSubtitle')}>
              <Table
                caption={t('admin.usersTableTitle')}
                columns={[
                  { key: 'full_name', header: t('auth.fullNameLabel') },
                  { key: 'phone', header: t('auth.phoneRequiredLabel'), render: (r) => r.phone || r.email || '-' },
                  {
                    key: 'role',
                    header: t('auth.roleLabel'),
                    render: (r) => (
                      <div className="cluster">
                        <StatusBadge
                          status={r.role === 'admin' ? 'urgent' : r.role === 'officer' ? 'assigned' : 'submitted'}
                          label={t(`roles.${r.role}`)}
                        />
                        <select
                          aria-label={`${t('admin.changeRoleFor')} ${r.full_name}`}
                          value={r.role}
                          onChange={(e) =>
                            setPendingRoleChange({
                              userId: r.id,
                              userName: r.full_name,
                              nextRole: e.target.value,
                            })
                          }
                          style={{
                            border: '1px solid var(--color-border-strong)',
                            borderRadius: 'var(--radius-sm)',
                            padding: '4px 8px',
                            fontSize: 'var(--text-xs)',
                          }}
                        >
                          {roleOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    ),
                  },
                ]}
                data={users}
                rowKey="id"
              />
            </Card>
          </div>
        )}

        {/* AUDIT LOGS */}
        {activeSection === 'audit' && (
          <Card title={t('admin.sections.audit')} subtitle={t('admin.auditSubtitle')}>
            <div className="stack-md">
              <div style={{ maxWidth: '300px' }}>
                <Dropdown
                  label={t('admin.auditFilterLabel')}
                  value={auditActionFilter}
                  onChange={(e) => setAuditActionFilter(e.target.value)}
                  options={[
                    { value: 'ASSIGN_OFFICER', label: 'ASSIGN_OFFICER' },
                    { value: 'UPDATE_STATUS', label: 'UPDATE_STATUS' },
                    { value: 'INTERNAL_NOTE', label: 'INTERNAL_NOTE' },
                    { value: 'CREATE_USER', label: 'CREATE_USER' },
                    { value: 'UPDATE_USER_ROLE', label: 'UPDATE_USER_ROLE' },
                    { value: 'UPDATE_SETTINGS', label: 'UPDATE_SETTINGS' },
                  ]}
                  placeholder={t('common.all')}
                />
              </div>
              <Table
                caption={t('admin.sections.audit')}
                columns={[
                  { key: 'action_type', header: t('admin.colAuditAction') },
                  { key: 'target_id', header: t('admin.colAuditTarget') },
                  { key: 'summary', header: t('admin.colAuditSummary') },
                  { key: 'actor_name', header: t('admin.colAuditActor'), render: (r) => r.actor_name || '-' },
                  {
                    key: 'created_at',
                    header: t('passenger.colLastUpdated'),
                    render: (r) => formatDateTime(r.created_at),
                  },
                ]}
                data={filteredAuditLogs}
                rowKey="id"
              />
            </div>
          </Card>
        )}

        {/* SETTINGS */}
        {activeSection === 'settings' && (
          <Card
            title={t('admin.sections.settings')}
            subtitle={t('admin.settingsSubtitle')}
            headerActions={<ShieldCheck size={18} color="var(--color-primary)" aria-hidden="true" />}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setPendingSettingsConfirm(true);
              }}
              className="stack-md"
              style={{ maxWidth: '520px' }}
            >
              <Input
                label={t('admin.slaDaysLabel')}
                type="number"
                value={settingsForm.sla_overdue_days}
                onChange={(e) => setSettingsForm((p) => ({ ...p, sla_overdue_days: e.target.value }))}
              />
              <Input
                label={t('admin.maxEvidenceLabel')}
                type="number"
                value={settingsForm.max_evidence_files}
                onChange={(e) => setSettingsForm((p) => ({ ...p, max_evidence_files: e.target.value }))}
              />
              <label className="auth-checkbox">
                <input
                  type="checkbox"
                  checked={settingsForm.require_rejection_reason}
                  onChange={(e) =>
                    setSettingsForm((p) => ({ ...p, require_rejection_reason: e.target.checked }))
                  }
                />
                <span>{t('admin.requireRejectionReasonLabel')}</span>
              </label>
              <label className="auth-checkbox">
                <input
                  type="checkbox"
                  checked={settingsForm.allow_anonymous_complaints}
                  onChange={(e) =>
                    setSettingsForm((p) => ({ ...p, allow_anonymous_complaints: e.target.checked }))
                  }
                />
                <span>{t('admin.allowAnonymousLabel')}</span>
              </label>
              <div>
                <Button type="submit" variant="primary">
                  {t('admin.saveSettingsBtn')}
                </Button>
              </div>
            </form>
          </Card>
        )}
      </div>

      {/* Complaint Management Detail Modal */}
      <AdminComplaintModal
        trackingCode={manageCode}
        officers={officersData.officers}
        isOpen={Boolean(manageCode)}
        onClose={() => setManageCode(null)}
        onUpdated={loadAllAdminData}
        formatDateTime={formatDateTime}
      />

      {/* Confirmation Dialog: Role Change */}
      <Modal
        isOpen={Boolean(pendingRoleChange)}
        onClose={() => setPendingRoleChange(null)}
        title={t('admin.confirmActionTitle')}
        size="sm"
        footer={
          <div className="cluster">
            <Button type="button" variant="outline" size="sm" onClick={() => setPendingRoleChange(null)}>
              {t('common.close')}
            </Button>
            <Button type="button" variant="primary" size="sm" loading={savingAction} onClick={confirmRoleUpdate}>
              {t('admin.confirmProceedBtn')}
            </Button>
          </div>
        }
      >
        <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>
          {pendingRoleChange
            ? t('admin.confirmRoleBody', {
                name: pendingRoleChange.userName,
                role: t(`roles.${pendingRoleChange.nextRole}`),
              })
            : ''}
        </p>
      </Modal>

      {/* Confirmation Dialog: Quick Assign */}
      <Modal
        isOpen={confirmQuickAssign}
        onClose={() => setConfirmQuickAssign(false)}
        title={t('admin.confirmActionTitle')}
        size="sm"
        footer={
          <div className="cluster">
            <Button type="button" variant="outline" size="sm" onClick={() => setConfirmQuickAssign(false)}>
              {t('common.close')}
            </Button>
            <Button type="button" variant="primary" size="sm" loading={savingAction} onClick={executeQuickAssign}>
              {t('admin.confirmProceedBtn')}
            </Button>
          </div>
        }
      >
        <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>
          {t('admin.confirmAssignBody', { code: quickAssign.tracking_code })}
        </p>
      </Modal>

      {/* Confirmation Dialog: Settings */}
      <Modal
        isOpen={pendingSettingsConfirm}
        onClose={() => setPendingSettingsConfirm(false)}
        title={t('admin.confirmActionTitle')}
        size="sm"
        footer={
          <div className="cluster">
            <Button type="button" variant="outline" size="sm" onClick={() => setPendingSettingsConfirm(false)}>
              {t('common.close')}
            </Button>
            <Button type="button" variant="primary" size="sm" loading={savingAction} onClick={executeSaveSettings}>
              {t('admin.confirmProceedBtn')}
            </Button>
          </div>
        }
      >
        <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>{t('admin.confirmSettingsBody')}</p>
      </Modal>
    </div>
  );
}
