import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Paperclip, Upload } from 'lucide-react';
import { ErrorState } from '../../components/common/ErrorState';
import { LoadingState } from '../../components/common/LoadingState';
import { PageHeader } from '../../components/common/PageHeader';
import { EvidenceUploadPanel } from '../../components/evidence/EvidenceUploadPanel';
import { ProtectedEvidenceGallery } from '../../components/evidence/ProtectedEvidenceGallery';
import { Alert, Button, Card, StatusBadge } from '../../components/ui';
import { useToast } from '../../context/ToastContext';
import { translateApiError } from '../../i18n/errorTranslator';
import { useTranslation } from '../../i18n/useTranslation';
import { evidenceService } from '../../services/evidenceService';
import { passengerService } from '../../services/passengerService';
import './PassengerDashboard.css';

function formatDateTime(isoValue) {
  if (!isoValue) return '-';
  const dt = new Date(isoValue);
  if (Number.isNaN(dt.getTime())) return String(isoValue);
  return dt.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function PassengerComplaintDetailPage() {
  const { trackingCode } = useParams();
  const { t } = useTranslation();
  const { showToast } = useToast();
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errorObj, setErrorObj] = useState(null);

  const [showAddEvidence, setShowAddEvidence] = useState(false);
  const [pendingFiles, setPendingFiles] = useState([]);
  const [uploadErrorKey, setUploadErrorKey] = useState('');
  const [uploadErrorParams, setUploadErrorParams] = useState({});
  const [uploadingMore, setUploadingMore] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(null);

  const loadDetails = useCallback(() => {
    setLoading(true);
    setErrorObj(null);
    passengerService
      .getComplaintDetails(trackingCode)
      .then((res) => setDetail(res.data))
      .catch((err) => setErrorObj(err))
      .finally(() => setLoading(false));
  }, [trackingCode]);

  useEffect(() => {
    loadDetails();
  }, [loadDetails]);

  if (loading) return <LoadingState message={t('passenger.details.loading')} />;
  if (errorObj) {
    return (
      <div className="stack-md">
        <ErrorState
          title={t('passenger.details.errorTitle')}
          message={translateApiError(errorObj, t)}
          onRetry={loadDetails}
        />
        <div>
          <Link to="/dashboard/complaints" style={{ textDecoration: 'none' }}>
            <Button variant="outline" size="sm" leftIcon={<ArrowLeft size={15} />}>
              {t('passenger.details.backToList')}
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const complaint = detail?.complaint || {};
  const evidence = detail?.evidence || [];
  const timeline = detail?.timeline || [];
  const maxEvidenceFiles = 5;
  const canAttachMore = evidence.length < maxEvidenceFiles;

  const handleUploadMore = async () => {
    if (pendingFiles.length === 0 || uploadingMore) return;
    setUploadingMore(true);
    setUploadProgress(0);
    setUploadErrorKey('');
    try {
      await evidenceService.uploadAdditionalEvidence(
        complaint.tracking_code,
        pendingFiles,
        setUploadProgress
      );
      pendingFiles.forEach((item) => {
        if (item.previewUrl && typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
          URL.revokeObjectURL(item.previewUrl);
        }
      });
      setPendingFiles([]);
      setShowAddEvidence(false);
      showToast({
        variant: 'success',
        title: t('evidence.uploadMoreSuccessTitle'),
        message: t('evidence.uploadMoreSuccessBody'),
      });
      loadDetails();
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('complaints.toastSubmitErrTitle'),
        message: translateApiError(err, t),
      });
    } finally {
      setUploadingMore(false);
      setUploadProgress(null);
    }
  };

  return (
    <div className="stack-lg">
      <PageHeader
        eyebrow={t('passenger.details.eyebrow')}
        title={t('track.complaintHeading', { code: complaint.tracking_code })}
        subtitle={t('passenger.details.subtitle')}
        actions={
          <Link to="/dashboard/complaints" style={{ textDecoration: 'none' }}>
            <Button variant="outline" size="sm" leftIcon={<ArrowLeft size={16} />}>
              {t('passenger.details.backToList')}
            </Button>
          </Link>
        }
      />

      {/* Complaint Information */}
      <Card
        title={t('passenger.details.infoTitle')}
        headerActions={<StatusBadge status={complaint.status} />}
      >
        <div className="stack-md">
          <div className="psg-detail-meta">
            <div className="psg-detail-field">
              <span>{t('passenger.colId')}</span>
              <strong>{complaint.tracking_code}</strong>
            </div>
            <div className="psg-detail-field">
              <span>{t('passenger.colRoute')}</span>
              <strong>{complaint.route_number}</strong>
            </div>
            <div className="psg-detail-field">
              <span>{t('passenger.colDistrict')}</span>
              <strong>{complaint.district || '-'}</strong>
            </div>
            <div className="psg-detail-field">
              <span>{t('complaints.stopLabel')}</span>
              <strong>{complaint.boarding_stop}</strong>
            </div>
            {complaint.latitude != null && complaint.longitude != null && (
              <div className="psg-detail-field">
                <span>{t('location.reviewCoordsLabel')}</span>
                <strong>
                  {Number(complaint.latitude).toFixed(4)}, {Number(complaint.longitude).toFixed(4)} (
                  {t(`location.sources.${complaint.location_source || 'manual'}`)})
                </strong>
              </div>
            )}
            <div className="psg-detail-field">
              <span>{t('passenger.colIncidentDate')}</span>
              <strong>{formatDateTime(complaint.incident_time)}</strong>
            </div>
            <div className="psg-detail-field">
              <span>{t('passenger.colCategory')}</span>
              <strong>{t(`categories.${complaint.category}.title`)}</strong>
            </div>
            <div className="psg-detail-field">
              <span>{t('track.priorityLabel')}</span>
              <div>
                <StatusBadge status={complaint.priority} />
              </div>
            </div>
            <div className="psg-detail-field">
              <span>{t('passenger.colLastUpdated')}</span>
              <strong>{formatDateTime(complaint.updated_at || complaint.created_at)}</strong>
            </div>
          </div>

          <div
            style={{
              padding: 'var(--space-4)',
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--color-surface-muted)',
              border: '1px solid var(--color-border)',
            }}
          >
            <strong style={{ display: 'block', fontSize: 'var(--text-xs)', marginBottom: '4px' }}>
              {t('passenger.details.descriptionLabel')}
            </strong>
            <p className={complaint.language_code === 'ta' ? 'tamil-text' : ''} style={{ margin: 0 }}>
              {complaint.description}
            </p>
          </div>
        </div>
      </Card>

      <div className="grid-2">
        {/* Submitted Evidence */}
        <Card
          title={t('passenger.details.evidenceTitle')}
          subtitle={t('passenger.details.evidenceSubtitle')}
          headerActions={<Paperclip size={18} color="var(--color-primary)" aria-hidden="true" />}
        >
          <div className="stack-md">
            {evidence.length === 0 ? (
              <Alert variant="info" title={t('passenger.details.noEvidenceTitle')}>
                {t('passenger.details.noEvidenceBody')}
              </Alert>
            ) : (
              <ProtectedEvidenceGallery evidence={evidence} formatDateTime={formatDateTime} />
            )}

            {canAttachMore && (
              <div className="stack-sm">
                <div className="cluster">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    leftIcon={<Upload size={14} />}
                    onClick={() => setShowAddEvidence((prev) => !prev)}
                  >
                    {showAddEvidence ? t('common.close') : t('evidence.attachMoreBtn')}
                  </Button>
                </div>

                {showAddEvidence && (
                  <div className="stack-sm">
                    <EvidenceUploadPanel
                      inputId="detail-evidence-input"
                      files={pendingFiles}
                      existingCount={evidence.length}
                      onAddFiles={(accepted) => setPendingFiles((prev) => [...prev, ...accepted])}
                      onRemoveFile={(id) =>
                        setPendingFiles((prev) => {
                          const victim = prev.find((x) => x.id === id);
                          if (
                            victim?.previewUrl &&
                            typeof URL !== 'undefined' &&
                            typeof URL.revokeObjectURL === 'function'
                          ) {
                            URL.revokeObjectURL(victim.previewUrl);
                          }
                          return prev.filter((x) => x.id !== id);
                        })
                      }
                      errorKey={uploadErrorKey}
                      errorParams={uploadErrorParams}
                      onSetError={(key, params) => {
                        setUploadErrorKey(key);
                        setUploadErrorParams(params || {});
                      }}
                      uploadProgress={uploadProgress}
                      uploading={uploadingMore}
                    />
                    {pendingFiles.length > 0 && (
                      <div className="cluster">
                        <Button
                          type="button"
                          variant="primary"
                          size="sm"
                          loading={uploadingMore}
                          disabled={uploadingMore}
                          onClick={handleUploadMore}
                        >
                          {t('evidence.uploadMoreSubmitBtn')}
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </Card>

        {/* Status Timeline & Authorized Officer Updates */}
        <Card
          title={t('passenger.details.timelineTitle')}
          subtitle={t('passenger.details.timelineSubtitle')}
        >
          {timeline.length === 0 ? (
            <Alert variant="info" title={t('passenger.details.noUpdatesTitle')}>
              {t('passenger.details.noUpdatesBody')}
            </Alert>
          ) : (
            <ol className="psg-timeline">
              {timeline.map((item) => (
                <li key={item.id} className="psg-timeline__item">
                  <span className="psg-timeline__dot" aria-hidden="true" />
                  <div className="psg-timeline__card">
                    <div className="psg-timeline__top">
                      <StatusBadge status={item.new_status} />
                      <span className="psg-timeline__time">{formatDateTime(item.created_at)}</span>
                    </div>
                    {item.actor_name && (
                      <span className="psg-timeline__actor">
                        {item.actor_name}
                        {item.actor_role ? ` (${t(`roles.${item.actor_role}`)})` : ''}
                        {item.actor_depot ? ` • ${item.actor_depot}` : ''}
                      </span>
                    )}
                    <p style={{ margin: 0, fontSize: 'var(--text-sm)' }}>{item.remarks}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </div>
  );
}
