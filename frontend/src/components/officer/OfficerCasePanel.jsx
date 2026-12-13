import { useEffect, useState } from 'react';
import { AlertTriangle, Building2, CheckCircle2, ClipboardCheck, MessageSquarePlus, Send } from 'lucide-react';
import { Alert, Button, Card, Dropdown, StatusBadge } from '../ui';
import { EmptyStateIllustration } from '../common/EmptyStateIllustration';
import { ProtectedEvidenceGallery } from '../evidence/ProtectedEvidenceGallery';
import { AiClassificationCard } from '../ai/AiClassificationCard';
import { useTranslation } from '../../i18n/useTranslation';
import { dashboardService } from '../../services/dashboardService';

const DEPARTMENT_OPTIONS = [
  { value: 'MTC_CHENNAI', label: 'MTC Chennai — Grievance Cell' },
  { value: 'TNSTC_VILLUPURAM', label: 'TNSTC Villupuram Division' },
  { value: 'TNSTC_COIMBATORE', label: 'TNSTC Coimbatore Division' },
  { value: 'TNSTC_MADURAI', label: 'TNSTC Madurai Division' },
  { value: 'TNSTC_SALEM', label: 'TNSTC Salem Division' },
  { value: 'TNSTC_KUMBAKONAM', label: 'TNSTC Kumbakonam Division' },
  { value: 'TNSTC_TIRUNELVELI', label: 'TNSTC Tirunelveli Division' },
  { value: 'SETC_TN', label: 'SETC Tamil Nadu Express' },
  { value: 'TNSTA_RTO', label: 'State Transport Authority (RTO)' },
];

const COMPLETED_SET = new Set(['resolved', 'closed', 'rejected']);

function FieldTextarea({ id, label, value, onChange, placeholder = '', rows = 3, required = false }) {
  return (
    <div className="ui-field">
      <label htmlFor={id} className="ui-field__label">
        <span>{label}</span>
        {required && (
          <span className="ui-field__required" aria-hidden="true">
            *
          </span>
        )}
      </label>
      <textarea
        id={id}
        className="ui-input__control"
        value={value}
        onChange={onChange}
        placeholder={placeholder}
        rows={rows}
        required={required}
      />
    </div>
  );
}

export function OfficerCasePanel({
  detail,
  loading,
  mode = 'details',
  onRefreshCase,
  onRefreshQueue,
  onToast,
  formatDateTime,
}) {
  const { t } = useTranslation();
  const complaint = detail?.complaint || null;
  const evidence = detail?.evidence || [];
  const timeline = detail?.timeline || [];

  const [findings, setFindings] = useState('');
  const [actionTaken, setActionTaken] = useState('');
  const [noteText, setNoteText] = useState('');
  const [noteInternal, setNoteInternal] = useState(true);
  const [infoMessage, setInfoMessage] = useState('');
  const [nextStatus, setNextStatus] = useState('investigation');
  const [statusRemarks, setStatusRemarks] = useState('');
  const [closureReason, setClosureReason] = useState('');
  const [selectedDepartment, setSelectedDepartment] = useState('MTC_CHENNAI');
  const [escalationReason, setEscalationReason] = useState('');
  const [submitting, setSubmitting] = useState('');
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    if (!complaint) return;
    setFindings(complaint.investigation_findings || '');
    setActionTaken(complaint.action_taken_summary || '');
    setClosureReason(complaint.closure_reason || '');
    setSelectedDepartment(complaint.department_routing?.department_code || 'MTC_CHENNAI');
    setEscalationReason('');
    setNextStatus(
      ['investigation', 'action_taken', 'resolved', 'rejected', 'urgent'].includes(complaint.status)
        ? complaint.status
        : 'investigation'
    );
    setActionError('');
  }, [complaint]);

  if (loading) {
    return (
      <Card title={t('officer.nav.details')}>
        <p className="muted-copy">{t('officer.loading')}</p>
      </Card>
    );
  }

  if (!complaint) {
    return (
      <EmptyStateIllustration
        title={t('officer.nav.details')}
        description={t('officer.casePanel.selectHint')}
      />
    );
  }

  const isCompleted = COMPLETED_SET.has(complaint.status);
  const trackingCode = complaint.tracking_code;

  const runAction = async (kind, fn) => {
    setSubmitting(kind);
    setActionError('');
    try {
      await fn();
      onToast?.({ title: t('common.ok'), message: t('officer.toastSaved'), variant: 'success' });
      await Promise.all([onRefreshCase?.(trackingCode), onRefreshQueue?.()]);
    } catch (err) {
      setActionError(err.message || t('common.error'));
    } finally {
      setSubmitting('');
    }
  };

  const handleAccept = () =>
    runAction('accept', () => dashboardService.acceptOfficerComplaint(trackingCode));

  const handleSaveFindings = (e) => {
    e.preventDefault();
    runAction('findings', () =>
      dashboardService.recordOfficerFindings(trackingCode, {
        investigation_findings: findings,
        action_taken_summary: actionTaken,
      })
    );
  };

  const handleAddNote = (e) => {
    e.preventDefault();
    runAction('note', async () => {
      await dashboardService.addOfficerNote(trackingCode, {
        note: noteText,
        is_internal: noteInternal,
      });
      setNoteText('');
    });
  };

  const handleRequestInfo = (e) => {
    e.preventDefault();
    runAction('info', async () => {
      await dashboardService.requestOfficerInfo(trackingCode, infoMessage);
      setInfoMessage('');
    });
  };

  const handleUpdateStatus = (e) => {
    e.preventDefault();
    runAction('status', async () => {
      await dashboardService.updateOfficerComplaintStatus(trackingCode, {
        status: nextStatus,
        remarks: statusRemarks,
        action_taken_summary: actionTaken,
        closure_reason: closureReason,
      });
      setStatusRemarks('');
    });
  };

  const handleAssignDepartment = (e) => {
    e.preventDefault();
    runAction('department', () =>
      dashboardService.assignOfficerDepartment(trackingCode, {
        department_code: selectedDepartment,
      })
    );
  };

  const handleEscalateCase = (e) => {
    e.preventDefault();
    runAction('escalate', async () => {
      await dashboardService.escalateOfficerComplaint(
        trackingCode,
        escalationReason.trim() || 'Escalated for overdue supervisory action.'
      );
      setEscalationReason('');
    });
  };

  const showDetailsBlock = mode === 'details';
  const showNotesForms = mode === 'details' || mode === 'notes';
  const showStatusForm = mode === 'details' || mode === 'status_updates';

  return (
    <div className="stack-gap">
      {actionError && (
        <Alert variant="danger" title={t('common.error')}>
          {actionError}
        </Alert>
      )}

      <Card
        title={`${trackingCode} — ${t(`categories.${complaint.category}.title`, {}, complaint.category)}`}
        subtitle={`${t('officer.colDistrict')}: ${complaint.district || '—'} • ${t('officer.colRoute')}: ${complaint.route_number || '—'}`}
        headerActions={
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
            <StatusBadge status={complaint.status} />
            {complaint.officer_accepted_at ? (
              <span className="off-tag">
                {t('officer.casePanel.acceptedBadge', { date: formatDateTime(complaint.officer_accepted_at) })}
              </span>
            ) : (
              !isCompleted && (
                <Button
                  type="button"
                  size="sm"
                  loading={submitting === 'accept'}
                  onClick={handleAccept}
                >
                  <CheckCircle2 size={15} aria-hidden="true" />
                  <span>{t('officer.casePanel.acceptBtn')}</span>
                </Button>
              )
            )}
          </div>
        }
      >
        <dl className="off-detail-kv">
          <div>
            <dt>{t('officer.casePanel.reporterLabel')}</dt>
            <dd>{complaint.reporter_name || '—'}</dd>
          </div>
          <div>
            <dt>{t('officer.colStop')}</dt>
            <dd>{complaint.boarding_stop || '—'}</dd>
          </div>
          <div>
            <dt>{t('officer.colIncidentTime')}</dt>
            <dd>{formatDateTime(complaint.incident_time)}</dd>
          </div>
          <div>
            <dt>{t('officer.casePanel.busRegLabel')}</dt>
            <dd>{complaint.bus_registration || '—'}</dd>
          </div>
          <div>
            <dt>{t('officer.colPriority')}</dt>
            <dd>{complaint.priority ? t(`statuses.${complaint.priority}`, {}, complaint.priority) : '—'}</dd>
          </div>
          <div>
            <dt>{t('officer.casePanel.locationSourceLabel')}</dt>
            <dd>{complaint.location_source || '—'}</dd>
          </div>
          <div>
            <dt>{t('grievance.departmentAssignedLabel')}</dt>
            <dd>{complaint.department_routing?.department_name || '—'}</dd>
          </div>
          <div>
            <dt>{t('grievance.externalStatusLabel')}</dt>
            <dd>
              {complaint.department_routing?.external_submission_confirmed
                ? `${t('grievance.externalConfirmedBadge')} (${complaint.department_routing.external_reference_number || ''})`
                : t('grievance.externalNotConfirmedBadge')}
            </dd>
          </div>
        </dl>

        {complaint.description && (
          <div style={{ marginTop: 'var(--space-4)' }}>
            <strong style={{ display: 'block', fontSize: 'var(--text-sm)', marginBottom: '0.25rem' }}>
              {t('officer.casePanel.incidentDetailsTitle')}
            </strong>
            <p style={{ margin: 0, lineHeight: 1.6 }}>{complaint.description}</p>
          </div>
        )}
      </Card>

      <div className="off-case-grid">
        <div className="stack-gap">
          {showNotesForms && (
            <>
              <Card title={t('officer.casePanel.findingsLabel')}>
                <form className="stack-gap" onSubmit={handleSaveFindings}>
                  <FieldTextarea
                    id="officer-findings"
                    label={t('officer.casePanel.findingsLabel')}
                    value={findings}
                    onChange={(e) => setFindings(e.target.value)}
                    placeholder={t('officer.casePanel.findingsPlaceholder')}
                    rows={3}
                    required
                  />
                  <FieldTextarea
                    id="officer-action-taken"
                    label={t('officer.casePanel.actionTakenLabel')}
                    value={actionTaken}
                    onChange={(e) => setActionTaken(e.target.value)}
                    placeholder={t('officer.casePanel.actionTakenPlaceholder')}
                    rows={2}
                  />
                  <Button type="submit" loading={submitting === 'findings'}>
                    <ClipboardCheck size={16} aria-hidden="true" />
                    <span>{t('officer.casePanel.saveFindingsBtn')}</span>
                  </Button>
                </form>
              </Card>

              <Card title={t('officer.casePanel.addNoteBtn')}>
                <form className="stack-gap" onSubmit={handleAddNote}>
                  <FieldTextarea
                    id="officer-note-input"
                    label={t('officer.casePanel.noteLabel')}
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder={t('officer.casePanel.notePlaceholder')}
                    rows={3}
                    required
                  />
                  <label className="off-checkbox-row">
                    <input
                      type="checkbox"
                      checked={noteInternal}
                      onChange={(e) => setNoteInternal(e.target.checked)}
                    />
                    <span>{t('officer.casePanel.internalNoteToggle')}</span>
                  </label>
                  <Button type="submit" variant="secondary" loading={submitting === 'note'}>
                    <MessageSquarePlus size={16} aria-hidden="true" />
                    <span>{t('officer.casePanel.addNoteBtn')}</span>
                  </Button>
                </form>
              </Card>

              {!isCompleted && (
                <Card title={t('officer.casePanel.requestInfoLabel')}>
                  <form className="stack-gap" onSubmit={handleRequestInfo}>
                    <FieldTextarea
                      id="officer-request-info"
                      label={t('officer.casePanel.requestInfoLabel')}
                      value={infoMessage}
                      onChange={(e) => setInfoMessage(e.target.value)}
                      placeholder={t('officer.casePanel.requestInfoPlaceholder')}
                      rows={2}
                      required
                    />
                    <Button type="submit" variant="secondary" loading={submitting === 'info'}>
                      <Send size={15} aria-hidden="true" />
                      <span>{t('officer.casePanel.requestInfoBtn')}</span>
                    </Button>
                  </form>
                </Card>
              )}
            </>
          )}

          {showStatusForm && (
            <Card title={t('officer.casePanel.statusUpdateTitle')}>
              <form className="stack-gap" onSubmit={handleUpdateStatus}>
                <Dropdown
                  id="officer-next-status"
                  label={t('officer.casePanel.newStatusLabel')}
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value)}
                  placeholder=""
                  options={[
                    { value: 'investigation', label: t('statuses.investigation') },
                    { value: 'action_taken', label: t('statuses.action_taken') },
                    { value: 'resolved', label: t('statuses.resolved') },
                    { value: 'rejected', label: t('statuses.rejected') },
                    { value: 'urgent', label: t('statuses.urgent') },
                  ]}
                />
                <FieldTextarea
                  id="officer-status-remarks"
                  label={t('officer.casePanel.remarksLabel')}
                  value={statusRemarks}
                  onChange={(e) => setStatusRemarks(e.target.value)}
                  placeholder={t('officer.casePanel.remarksPlaceholder')}
                  rows={3}
                  required
                />
                {['resolved', 'rejected'].includes(nextStatus) && (
                  <FieldTextarea
                    id="officer-closure-reason"
                    label={t('officer.casePanel.closureReasonLabel')}
                    value={closureReason}
                    onChange={(e) => setClosureReason(e.target.value)}
                    rows={2}
                  />
                )}
                <Button type="submit" loading={submitting === 'status'}>
                  {t('officer.casePanel.updateStatusBtn')}
                </Button>
              </form>
            </Card>
          )}

          {showStatusForm && (
            <Card title={t('grievance.departmentSelectLabel')}>
              <form className="stack-gap" onSubmit={handleAssignDepartment}>
                <Dropdown
                  id="officer-department-select"
                  label={t('grievance.departmentAssignedLabel')}
                  value={selectedDepartment}
                  onChange={(e) => setSelectedDepartment(e.target.value)}
                  options={DEPARTMENT_OPTIONS}
                />
                <Button type="submit" variant="secondary" loading={submitting === 'department'}>
                  <Building2 size={15} aria-hidden="true" />
                  <span>{t('grievance.assignDepartmentBtn')}</span>
                </Button>
              </form>
            </Card>
          )}

          {!isCompleted && complaint.status !== 'urgent' && (
            <Card title={t('grievance.escalateBtn')}>
              <form className="stack-gap" onSubmit={handleEscalateCase}>
                <FieldTextarea
                  id="officer-escalation-reason"
                  label={t('grievance.escalationReasonLabel')}
                  value={escalationReason}
                  onChange={(e) => setEscalationReason(e.target.value)}
                  placeholder={t('grievance.escalationReasonPlaceholder')}
                  rows={2}
                />
                <Button type="submit" variant="danger" loading={submitting === 'escalate'}>
                  <AlertTriangle size={15} aria-hidden="true" />
                  <span>{t('grievance.escalateBtn')}</span>
                </Button>
              </form>
            </Card>
          )}
        </div>

        <div className="stack-gap">
          {showDetailsBlock && detail?.ai_classification && (
            <AiClassificationCard
              ai={detail.ai_classification}
              trackingCode={trackingCode}
              canReview
              onReviewed={() => Promise.all([onRefreshCase?.(trackingCode), onRefreshQueue?.()])}
            />
          )}

          {showDetailsBlock && (
            <Card title={t('officer.casePanel.evidenceTitle')}>
              {evidence.length === 0 ? (
                <p className="muted-copy">{t('officer.casePanel.noEvidence')}</p>
              ) : (
                <ProtectedEvidenceGallery evidence={evidence} formatDateTime={formatDateTime} />
              )}
            </Card>
          )}

          <Card title={t('officer.casePanel.timelineTitle')}>
            {timeline.length === 0 ? (
              <p className="muted-copy">{t('officer.casePanel.noTimeline')}</p>
            ) : (
              <ul className="off-timeline">
                {timeline.map((item) => (
                  <li
                    key={item.id}
                    className={`off-timeline__item ${item.is_internal ? 'off-timeline__item--internal' : ''}`}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', alignItems: 'center', marginBottom: '0.25rem' }}>
                      <StatusBadge status={item.new_status} />
                      <span className={`off-tag ${item.is_internal ? 'off-tag--internal' : ''}`}>
                        {item.is_internal ? t('officer.casePanel.internalTag') : t('officer.casePanel.publicTag')}
                      </span>
                      <span className="muted-copy" style={{ fontSize: 'var(--text-xs)' }}>
                        {formatDateTime(item.created_at)}
                      </span>
                    </div>
                    <p style={{ margin: '0.2rem 0', fontSize: 'var(--text-sm)' }}>{item.remarks}</p>
                    {item.actor_name && (
                      <div className="muted-copy" style={{ fontSize: 'var(--text-xs)' }}>
                        {item.actor_name} {item.actor_depot ? `(${item.actor_depot})` : ''}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
