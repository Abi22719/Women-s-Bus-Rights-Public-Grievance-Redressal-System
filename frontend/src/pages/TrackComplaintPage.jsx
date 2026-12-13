import { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { History, Lock, Search, ShieldCheck } from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { DepartmentRoutingCard } from '../components/complaints/DepartmentRoutingCard';
import { TrackingTimeline } from '../components/tracking/TrackingTimeline';
import { Alert, Button, Card, Input, StatusBadge } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { VoiceAssistButton } from '../features/voice/VoiceAssistButton';
import { translateApiError } from '../i18n/errorTranslator';
import { useTranslation } from '../i18n/useTranslation';
import { complaintService } from '../services/complaintService';
import { passengerService } from '../services/passengerService';
import '../components/tracking/TrackingTimeline.css';

export function TrackComplaintPage() {
  const { language, t } = useTranslation();
  const { isAuthenticated } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlCode = (searchParams.get('code') || '').trim();

  const [trackingCode, setTrackingCode] = useState(urlCode || 'WBR-2026-0001');
  const [loading, setLoading] = useState(false);
  const [complaint, setComplaint] = useState(null);
  const [timeline, setTimeline] = useState([]);
  const [accessScope, setAccessScope] = useState('public_limited');
  const [errorMsg, setErrorMsg] = useState('');
  const [validationKey, setValidationKey] = useState('');

  const [myComplaints, setMyComplaints] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);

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

  const runLookup = useCallback(
    async (codeToFetch) => {
      const clean = (codeToFetch || '').trim();
      if (!clean) {
        setValidationKey('track.codeRequired');
        setErrorMsg('');
        return;
      }

      setLoading(true);
      setValidationKey('');
      setErrorMsg('');
      setComplaint(null);
      setTimeline([]);
      try {
        const res = await complaintService.getByTrackingCode(clean);
        const comp = res.data?.complaint || null;
        setComplaint(comp);
        setTimeline(res.data?.timeline || []);
        setAccessScope(res.data?.access_scope || comp?.access_scope || 'public_limited');
      } catch (err) {
        setErrorMsg(translateApiError(err, t));
      } finally {
        setLoading(false);
      }
    },
    [t]
  );

  useEffect(() => {
    if (urlCode) {
      setTrackingCode(urlCode);
      runLookup(urlCode);
    }
  }, [urlCode, runLookup]);

  useEffect(() => {
    if (!isAuthenticated) {
      setMyComplaints([]);
      return undefined;
    }
    let active = true;
    setHistoryLoading(true);
    passengerService
      .listMyComplaints()
      .then((res) => {
        if (active) {
          setMyComplaints(res.data?.complaints || []);
        }
      })
      .catch(() => {
        if (active) setMyComplaints([]);
      })
      .finally(() => {
        if (active) setHistoryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  const handleLookup = (event) => {
    event.preventDefault();
    const clean = trackingCode.trim();
    if (clean) {
      setSearchParams({ code: clean });
    }
    runLookup(clean);
  };

  const handleSelectFromHistory = (code) => {
    setTrackingCode(code);
    setSearchParams({ code });
    runLookup(code);
  };

  const resolvedError = validationKey ? t(validationKey) : errorMsg;
  const resolvedRemarks =
    complaint?.public_remarks ||
    (timeline.length > 0 ? timeline[timeline.length - 1]?.remarks : '') ||
    t('track.defaultPublicRemark');

  return (
    <div className="container stack-lg">
      <PageHeader
        eyebrow={t('track.eyebrow')}
        title={t('track.title')}
        subtitle={t('track.subtitle')}
      />

      {/* Search Bar */}
      <Card title={t('track.searchCardTitle')}>
        <form onSubmit={handleLookup} className="cluster" style={{ alignItems: 'flex-end' }}>
          <div style={{ flex: '1 1 220px', minWidth: 0, maxWidth: '100%' }}>
            <Input
              label={t('track.codeLabel')}
              value={trackingCode}
              onChange={(e) => {
                setTrackingCode(e.target.value);
                setValidationKey('');
              }}
              placeholder={t('track.codePlaceholder')}
              required
            />
          </div>
          <Button type="submit" variant="primary" leftIcon={<Search size={18} />} loading={loading}>
            {t('track.checkBtn')}
          </Button>
        </form>
      </Card>

      {/* Authenticated User's Complaint History */}
      {isAuthenticated ? (
        <Card
          title={t('track.myHistoryTitle')}
          subtitle={t('track.myHistorySubtitle')}
          headerActions={<History size={18} color="var(--color-primary)" aria-hidden="true" />}
        >
          {historyLoading ? (
            <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-ink-muted)' }}>
              {t('track.loadingHistory')}
            </p>
          ) : myComplaints.length === 0 ? (
            <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-ink-muted)' }}>
              {t('track.emptyHistory')}
            </p>
          ) : (
            <div className="trk-history-grid">
              {myComplaints.slice(0, 6).map((item) => {
                const isSelected = complaint?.tracking_code === item.tracking_code;
                return (
                  <button
                    key={item.tracking_code}
                    type="button"
                    className={`trk-history-item ${isSelected ? 'trk-history-item--active' : ''}`}
                    onClick={() => handleSelectFromHistory(item.tracking_code)}
                  >
                    <div className="trk-step__head">
                      <strong style={{ fontSize: 'var(--text-sm)', color: 'var(--color-primary-active)' }}>
                        {item.tracking_code}
                      </strong>
                      <StatusBadge status={item.status} />
                    </div>
                    <span style={{ fontSize: 'var(--text-xs)', fontWeight: 600 }}>
                      {item.category ? t(`categories.${item.category}.title`) : '-'}
                    </span>
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)' }}>
                      {t('complaints.routeLabel')}: {item.route_number}
                      {item.district ? ` • ${item.district}` : ''} &bull; {formatDateTime(item.created_at)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </Card>
      ) : (
        <Alert variant="info" title={t('track.myHistoryTitle')}>
          <div className="cluster" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <span>{t('track.signInHistoryHint')}</span>
            <Link to="/login" style={{ textDecoration: 'none' }}>
              <Button size="sm" variant="outline">
                {t('nav.login')}
              </Button>
            </Link>
          </div>
        </Alert>
      )}

      {resolvedError && (
        <Alert variant="warning" title={t('track.lookupNoticeTitle')}>
          {resolvedError}
        </Alert>
      )}

      {complaint && (
        <div className="stack-lg">
          {/* Tracking Summary Card */}
          <Card
            title={t('track.complaintHeading', { code: complaint.tracking_code })}
            subtitle={t('track.routeStopMeta', {
              route: complaint.route_number,
              stop: complaint.district || '-',
            })}
            headerActions={
              <div className="cluster">
                <span className="ev-limit-pill">
                  {accessScope === 'authorized_full' ? (
                    <>
                      <ShieldCheck size={14} color="var(--color-primary)" aria-hidden="true" />
                      {t('track.authorizedScopeBadge')}
                    </>
                  ) : (
                    <>
                      <Lock size={14} color="var(--color-ink-secondary)" aria-hidden="true" />
                      {t('track.publicScopeBadge')}
                    </>
                  )}
                </span>
                <StatusBadge status={complaint.status} />
              </div>
            }
          >
            <div className="stack-md">
              {complaint.status === 'rejected' && (
                <Alert variant="danger" title={t('track.rejectionTitle')}>
                  {complaint.rejection_reason || resolvedRemarks}
                </Alert>
              )}

              <div className="trk-meta-grid">
                <div className="trk-meta-box">
                  <span className="trk-meta-label">{t('complaints.wizard.trackingIdLabel')}</span>
                  <span className="trk-meta-val">{complaint.tracking_code}</span>
                </div>
                <div className="trk-meta-box">
                  <span className="trk-meta-label">{t('track.categoryLabel')}</span>
                  <span className="trk-meta-val">
                    {complaint.category ? t(`categories.${complaint.category}.title`) : '-'}
                  </span>
                </div>
                <div className="trk-meta-box">
                  <span className="trk-meta-label">{t('track.routeNumberLabel')}</span>
                  <span className="trk-meta-val">{complaint.route_number || '-'}</span>
                </div>
                <div className="trk-meta-box">
                  <span className="trk-meta-label">{t('track.districtLabel')}</span>
                  <span className="trk-meta-val">{complaint.district || '-'}</span>
                </div>
                <div className="trk-meta-box">
                  <span className="trk-meta-label">{t('passenger.colIncidentDate')}</span>
                  <span className="trk-meta-val">{formatDateTime(complaint.incident_time)}</span>
                </div>
                <div className="trk-meta-box">
                  <span className="trk-meta-label">{t('track.submissionDateLabel')}</span>
                  <span className="trk-meta-val">{formatDateTime(complaint.created_at)}</span>
                </div>
                <div className="trk-meta-box">
                  <span className="trk-meta-label">{t('track.currentStatusLabel')}</span>
                  <div>
                    <StatusBadge status={complaint.status} />
                  </div>
                </div>
                <div className="trk-meta-box">
                  <span className="trk-meta-label">{t('track.lastUpdatedLabel')}</span>
                  <span className="trk-meta-val">{formatDateTime(complaint.updated_at)}</span>
                </div>
                <div className="trk-meta-box">
                  <span className="trk-meta-label">{t('grievance.departmentAssignedLabel')}</span>
                  <span className="trk-meta-val">
                    {complaint.department_assigned || complaint.department_routing?.department_name || '-'}
                  </span>
                </div>
                <div className="trk-meta-box">
                  <span className="trk-meta-label">{t('grievance.officerAssignmentLabel')}</span>
                  <span className="trk-meta-val">{complaint.officer_assignment_status || '-'}</span>
                </div>
                <div className="trk-meta-box">
                  <span className="trk-meta-label">{t('grievance.investigationProgressLabel')}</span>
                  <span className="trk-meta-val">{complaint.investigation_progress || '-'}</span>
                </div>
                <div className="trk-meta-box">
                  <span className="trk-meta-label">{t('grievance.actionTakenLabel')}</span>
                  <span className="trk-meta-val">{complaint.action_taken || '-'}</span>
                </div>
                <div className="trk-meta-box">
                  <span className="trk-meta-label">{t('grievance.resolutionRemarksLabel')}</span>
                  <span className="trk-meta-val">{complaint.resolution_remarks || resolvedRemarks}</span>
                </div>
              </div>

              <div className="trk-meta-box">
                <div className="cluster" style={{ justifyContent: 'space-between', marginBottom: '4px' }}>
                  <span className="trk-meta-label" style={{ marginBottom: 0 }}>{t('track.remarksLabel')}</span>
                  <VoiceAssistButton
                    text={`${complaint.tracking_code}. ${t('track.currentStatusLabel')}: ${complaint.status}. ${resolvedRemarks || ''}`}
                    label={t('voiceAssistant.readAloudBtn')}
                  />
                </div>
                <p style={{ margin: 0, fontSize: 'var(--text-sm)', color: 'var(--color-ink)' }}>
                  {resolvedRemarks}
                </p>
              </div>

              {accessScope === 'authorized_full' && complaint.description && (
                <div className="trk-meta-box">
                  <div className="cluster" style={{ justifyContent: 'space-between', marginBottom: '4px' }}>
                    <span className="trk-meta-label" style={{ marginBottom: 0 }}>
                      {t('passenger.details.descriptionLabel')}
                    </span>
                    <Link
                      to={`/dashboard/complaints/${encodeURIComponent(complaint.tracking_code)}`}
                      style={{ textDecoration: 'none' }}
                    >
                      <Button size="sm" variant="outline">
                        {t('passenger.viewDetails')}
                      </Button>
                    </Link>
                  </div>
                  <p className={complaint.language_code === 'ta' ? 'tamil-text' : ''} style={{ margin: 0 }}>
                    {complaint.description}
                  </p>
                </div>
              )}
            </div>
          </Card>

          {/* Department Routing & Official Submission Channels */}
          {complaint.department_routing && (
            <DepartmentRoutingCard
              trackingCode={complaint.tracking_code}
              routing={complaint.department_routing}
              allowConfirmation={accessScope === 'authorized_full'}
              onRoutingUpdated={(updatedRouting) =>
                setComplaint((prev) =>
                  prev
                    ? {
                        ...prev,
                        department_routing: updatedRouting,
                        department_assigned: updatedRouting.department_name,
                      }
                    : prev
                )
              }
            />
          )}

          {/* Vertical Timeline & Preserved Update History */}
          <div className="grid-2">
            <Card title={t('track.timelineTitle')} subtitle={t('track.timelineSubtitle')}>
              <TrackingTimeline
                status={complaint.status}
                history={timeline}
                rejectionReason={complaint.rejection_reason}
                formatDateTime={formatDateTime}
              />
            </Card>

            <Card title={t('track.historyTitle')} subtitle={t('track.historySubtitle')}>
              {timeline.length === 0 ? (
                <Alert variant="info" title={t('track.historyTitle')}>
                  {t('track.noUpdatesYet')}
                </Alert>
              ) : (
                <ol className="trk-updates-list">
                  {timeline.map((item, idx) => (
                    <li key={item.id || idx} className="trk-update-row">
                      <div className="trk-step__head" style={{ marginBottom: '4px' }}>
                        <StatusBadge status={item.new_status} />
                        <span className="trk-step__time" style={{ marginTop: 0 }}>
                          {formatDateTime(item.created_at)}
                        </span>
                      </div>
                      {item.previous_status && (
                        <span
                          style={{
                            display: 'block',
                            fontSize: 'var(--text-xs)',
                            color: 'var(--color-ink-muted)',
                            marginBottom: '2px',
                          }}
                        >
                          {t(`statuses.${item.previous_status}`)} &rarr; {t(`statuses.${item.new_status}`)}
                        </span>
                      )}
                      {accessScope === 'authorized_full' && item.actor_name && (
                        <span
                          style={{
                            display: 'block',
                            fontSize: 'var(--text-xs)',
                            fontWeight: 700,
                            color: 'var(--color-primary-active)',
                            marginBottom: '2px',
                          }}
                        >
                          {item.actor_name}
                          {item.actor_role ? ` (${t(`roles.${item.actor_role}`)})` : ''}
                        </span>
                      )}
                      <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>{item.remarks}</p>
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
