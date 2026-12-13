import { useEffect, useState } from 'react';
import { Lock, ShieldAlert, UserCheck } from 'lucide-react';
import { Alert, Button, Dropdown, Input, Modal, StatusBadge } from '../ui';
import { LoadingState } from '../common/LoadingState';
import { ProtectedEvidenceGallery } from '../evidence/ProtectedEvidenceGallery';
import { AiClassificationCard } from '../ai/AiClassificationCard';
import { COMPLAINT_STATUS_IDS } from '../../data/homepageContent';
import { useToast } from '../../context/ToastContext';
import { translateApiError } from '../../i18n/errorTranslator';
import { useTranslation } from '../../i18n/useTranslation';
import { dashboardService } from '../../services/dashboardService';

export function AdminComplaintModal({
  trackingCode,
  officers = [],
  isOpen,
  onClose,
  onUpdated,
  formatDateTime,
}) {
  const { t } = useTranslation();
  const { showToast } = useToast();

  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const [selectedOfficerId, setSelectedOfficerId] = useState('');
  const [assignNote, setAssignNote] = useState('');

  const [nextStatus, setNextStatus] = useState('under_review');
  const [statusRemarks, setStatusRemarks] = useState('');
  const [closureReason, setClosureReason] = useState('');

  const [internalNote, setInternalNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const [confirmAction, setConfirmAction] = useState(null);
  const [submittingConfirm, setSubmittingConfirm] = useState(false);

  const loadDetail = () => {
    if (!trackingCode) return;
    setLoading(true);
    setErrorMsg('');
    dashboardService
      .getAdminComplaintDetail(trackingCode)
      .then((res) => {
        setDetail(res.data);
        const comp = res.data?.complaint || {};
        setSelectedOfficerId(comp.assigned_officer_id ? String(comp.assigned_officer_id) : '');
        setNextStatus(comp.status || 'under_review');
        setClosureReason(comp.closure_reason || '');
      })
      .catch((err) => setErrorMsg(translateApiError(err, t)))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (isOpen && trackingCode) {
      loadDetail();
    } else if (!isOpen) {
      setDetail(null);
      setConfirmAction(null);
      setStatusRemarks('');
      setAssignNote('');
      setInternalNote('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, trackingCode]);

  const executeConfirmedAction = async () => {
    if (!confirmAction || !trackingCode) return;
    setSubmittingConfirm(true);
    try {
      if (confirmAction.type === 'assign') {
        await dashboardService.assignComplaintOfficer(trackingCode, {
          officer_id: Number(selectedOfficerId),
          remarks: assignNote.trim(),
        });
        showToast({
          variant: 'success',
          title: t('admin.assignSuccessTitle'),
          message: t('admin.assignSuccessBody', { code: trackingCode }),
        });
        setAssignNote('');
      } else if (confirmAction.type === 'status') {
        await dashboardService.updateAdminComplaintStatus(trackingCode, {
          status: nextStatus,
          remarks: statusRemarks.trim(),
          reason: closureReason.trim() || statusRemarks.trim(),
        });
        showToast({
          variant: 'success',
          title: t('admin.statusSuccessTitle'),
          message: t('admin.statusSuccessBody', { code: trackingCode }),
        });
        setStatusRemarks('');
      }
      setConfirmAction(null);
      loadDetail();
      onUpdated?.();
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('admin.userErrorTitle'),
        message: translateApiError(err, t),
      });
    } finally {
      setSubmittingConfirm(false);
    }
  };

  const handleAddInternalNote = async (e) => {
    e.preventDefault();
    if (internalNote.trim().length < 3) return;
    setSavingNote(true);
    try {
      await dashboardService.addAdminInternalNote(trackingCode, internalNote.trim());
      setInternalNote('');
      showToast({
        variant: 'success',
        title: t('admin.noteSuccessTitle'),
        message: t('admin.noteSuccessBody'),
      });
      loadDetail();
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('admin.userErrorTitle'),
        message: translateApiError(err, t),
      });
    } finally {
      setSavingNote(false);
    }
  };

  const complaint = detail?.complaint || {};
  const evidence = detail?.evidence || [];
  const timeline = detail?.timeline || [];

  const officerOptions = officers
    .filter((o) => o.is_active)
    .map((o) => ({
      value: String(o.id),
      label: `${o.officer_identifier} — ${o.full_name}`,
    }));

  const statusOptions = COMPLAINT_STATUS_IDS.map((id) => ({
    value: id,
    label: t(`statuses.${id}`),
  }));

  const requiresReason = ['rejected', 'closed', 'resolved'].includes(nextStatus);

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title={t('admin.manageModalTitle', { code: trackingCode || '' })}
        size="lg"
      >
        {loading ? (
          <LoadingState message={t('admin.loading')} />
        ) : errorMsg ? (
          <Alert variant="danger" title={t('admin.errorTitle')}>
            {errorMsg}
          </Alert>
        ) : detail ? (
          <div className="stack-md">
            <div className="cluster" style={{ justifyContent: 'space-between' }}>
              <div className="cluster">
                <strong>{complaint.tracking_code}</strong>
                <StatusBadge status={complaint.status} />
                <StatusBadge status={complaint.priority} />
              </div>
              <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)' }}>
                {complaint.assigned_officer_identifier
                  ? `${t('admin.assignedToLabel')}: ${complaint.assigned_officer_identifier} (${complaint.assigned_officer_name})`
                  : t('admin.unassignedLabel')}
              </span>
            </div>

            <div className="trk-meta-grid">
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
                <span className="trk-meta-label">{t('complaints.stopLabel')}</span>
                <span className="trk-meta-val">{complaint.boarding_stop || '-'}</span>
              </div>
            </div>

            <div className="adm-note-card">
              <strong style={{ display: 'block', fontSize: 'var(--text-xs)', marginBottom: '4px' }}>
                {t('passenger.details.descriptionLabel')}
              </strong>
              <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>{complaint.description}</p>
            </div>

            {detail?.ai_classification && (
              <AiClassificationCard
                ai={detail.ai_classification}
                trackingCode={complaint.tracking_code}
                canReview
                onReviewed={() => {
                  loadDetail();
                  onUpdated?.();
                }}
              />
            )}

            {/* Evidence Review */}
            <div className="stack-sm">
              <strong style={{ fontSize: 'var(--text-sm)' }}>{t('admin.sections.evidence')}</strong>
              {evidence.length === 0 ? (
                <p style={{ margin: 0, fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)' }}>
                  {t('passenger.details.noEvidenceBody')}
                </p>
              ) : (
                <ProtectedEvidenceGallery evidence={evidence} formatDateTime={formatDateTime} />
              )}
            </div>

            {/* Assign Authorized Officer */}
            <div className="adm-note-card stack-sm">
              <strong className="cluster" style={{ fontSize: 'var(--text-sm)' }}>
                <UserCheck size={16} color="var(--color-primary)" aria-hidden="true" />
                <span>{t('admin.assignOfficerTitle')}</span>
              </strong>
              <div className="grid-2">
                <Dropdown
                  label={t('admin.selectOfficerLabel')}
                  value={selectedOfficerId}
                  onChange={(e) => setSelectedOfficerId(e.target.value)}
                  options={officerOptions}
                  placeholder={t('admin.selectOfficerPlaceholder')}
                />
                <Input
                  label={t('admin.assignRemarkLabel')}
                  value={assignNote}
                  onChange={(e) => setAssignNote(e.target.value)}
                  placeholder={t('admin.assignRemarkPlaceholder')}
                />
              </div>
              <div>
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  disabled={!selectedOfficerId}
                  onClick={() => setConfirmAction({ type: 'assign' })}
                >
                  {t('admin.assignConfirmBtn')}
                </Button>
              </div>
            </div>

            {/* Update Status & Rejection/Closure Reason */}
            <div className="adm-note-card stack-sm">
              <strong className="cluster" style={{ fontSize: 'var(--text-sm)' }}>
                <ShieldAlert size={16} color="var(--color-accent)" aria-hidden="true" />
                <span>{t('admin.updateStatusTitle')}</span>
              </strong>
              <div className="grid-2">
                <Dropdown
                  label={t('admin.newStatusLabel')}
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value)}
                  options={statusOptions}
                />
                <Input
                  label={t('admin.publicRemarkLabel')}
                  value={statusRemarks}
                  onChange={(e) => setStatusRemarks(e.target.value)}
                  placeholder={t('admin.publicRemarkPlaceholder')}
                />
              </div>
              {requiresReason && (
                <Input
                  label={t('admin.closureReasonLabel')}
                  value={closureReason}
                  onChange={(e) => setClosureReason(e.target.value)}
                  placeholder={t('admin.closureReasonPlaceholder')}
                  required
                />
              )}
              <div>
                <Button
                  type="button"
                  size="sm"
                  variant="accent"
                  disabled={statusRemarks.trim().length < 5}
                  onClick={() => setConfirmAction({ type: 'status' })}
                >
                  {t('admin.updateStatusBtn')}
                </Button>
              </div>
            </div>

            {/* Internal Admin Notes */}
            <form onSubmit={handleAddInternalNote} className="adm-note-card stack-sm">
              <strong className="cluster" style={{ fontSize: 'var(--text-sm)' }}>
                <Lock size={15} color="var(--color-warning)" aria-hidden="true" />
                <span>{t('admin.internalNotesTitle')}</span>
              </strong>
              <Input
                label={t('admin.internalNoteLabel')}
                value={internalNote}
                onChange={(e) => setInternalNote(e.target.value)}
                placeholder={t('admin.internalNotePlaceholder')}
              />
              <div>
                <Button
                  type="submit"
                  size="sm"
                  variant="secondary"
                  loading={savingNote}
                  disabled={internalNote.trim().length < 3}
                >
                  {t('admin.addInternalNoteBtn')}
                </Button>
              </div>
            </form>

            {/* Full Timeline (Public Updates + Internal Admin Notes) */}
            <div className="stack-sm">
              <strong style={{ fontSize: 'var(--text-sm)' }}>{t('admin.timelineHeading')}</strong>
              {timeline.map((item) => (
                <div
                  key={item.id}
                  className={`adm-note-card ${item.is_internal ? 'adm-note-card--internal' : ''}`}
                >
                  <div className="cluster" style={{ justifyContent: 'space-between', marginBottom: '4px' }}>
                    <div className="cluster">
                      <StatusBadge status={item.new_status} />
                      {item.is_internal && (
                        <span className="adm-internal-badge">
                          <Lock size={11} aria-hidden="true" />
                          {t('admin.internalBadge')}
                        </span>
                      )}
                    </div>
                    <span style={{ fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)' }}>
                      {formatDateTime ? formatDateTime(item.created_at) : item.created_at}
                    </span>
                  </div>
                  <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>{item.remarks}</p>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </Modal>

      {/* Confirmation Dialog */}
      <Modal
        isOpen={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        title={t('admin.confirmActionTitle')}
        size="sm"
        footer={
          <div className="cluster">
            <Button type="button" variant="outline" size="sm" onClick={() => setConfirmAction(null)}>
              {t('common.close')}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              loading={submittingConfirm}
              onClick={executeConfirmedAction}
            >
              {t('admin.confirmProceedBtn')}
            </Button>
          </div>
        }
      >
        <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>
          {confirmAction?.type === 'assign'
            ? t('admin.confirmAssignBody', { code: trackingCode })
            : t('admin.confirmStatusBody', { code: trackingCode, status: t(`statuses.${nextStatus}`) })}
        </p>
      </Modal>
    </>
  );
}
