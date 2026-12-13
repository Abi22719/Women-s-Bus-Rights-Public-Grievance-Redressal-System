import { useState } from 'react';
import { CheckCircle2, Download, ExternalLink, FileCheck2, PhoneCall, ShieldAlert } from 'lucide-react';
import { Alert, Button, Card, Dropdown, Input } from '../ui';
import { useToast } from '../../context/ToastContext';
import { translateApiError } from '../../i18n/errorTranslator';
import { useTranslation } from '../../i18n/useTranslation';
import { complaintService } from '../../services/complaintService';

/**
 * Displays responsible Tamil Nadu transport department routing, honest external integration notice,
 * official government submission links/helplines, report download, and external submission confirmation.
 */
export function DepartmentRoutingCard({
  trackingCode,
  routing,
  receiptToken = '',
  allowConfirmation = false,
  onRoutingUpdated,
}) {
  const { t } = useTranslation();
  const { showToast } = useToast();

  const [localRouting, setLocalRouting] = useState(routing || null);
  const currentRouting = localRouting || routing;

  const [extChannel, setExtChannel] = useState('tn_cm_helpline');
  const [extRef, setExtRef] = useState('');
  const [extNotes, setExtNotes] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [confirmError, setConfirmError] = useState('');

  if (!currentRouting || !trackingCode) return null;

  const channels = currentRouting.official_channels || [];
  const helplines = currentRouting.official_helplines || [
    { name: 'Women Helpline', number: '181' },
    { name: 'Police Women Safety', number: '1091' },
    { name: 'CM Helpline', number: '1100' },
  ];

  const reportHref = (fmt = 'txt') => {
    const tokenParam = receiptToken ? `&receipt_token=${encodeURIComponent(receiptToken)}` : '';
    return `/api/v1/complaints/${encodeURIComponent(trackingCode)}/report?format=${fmt}${tokenParam}`;
  };

  const handleConfirmExternal = async (e) => {
    e.preventDefault();
    if (!extRef.trim()) {
      setConfirmError(t('grievance.externalRefPlaceholder'));
      return;
    }
    setConfirming(true);
    setConfirmError('');
    try {
      const res = await complaintService.confirmExternalSubmission(trackingCode, {
        confirmed: true,
        external_channel: extChannel,
        external_reference_number: extRef.trim(),
        external_notes: extNotes.trim(),
        ...(receiptToken ? { receipt_token: receiptToken } : {}),
      });
      const updated = res?.data?.department_routing;
      if (updated) {
        setLocalRouting(updated);
        onRoutingUpdated?.(updated);
      }
      showToast({
        variant: 'success',
        title: t('common.ok'),
        message: t('grievance.externalConfirmSuccess'),
      });
    } catch (err) {
      setConfirmError(translateApiError(err, t));
    } finally {
      setConfirming(false);
    }
  };

  return (
    <Card
      title={t('grievance.routingCardTitle')}
      subtitle={`${currentRouting.department_code || ''} ${currentRouting.bus_operator ? `• ${currentRouting.bus_operator}` : ''}`.trim()}
      headerActions={
        <span
          className="ev-limit-pill"
          style={{
            backgroundColor: currentRouting.external_submission_confirmed ? '#dcfce7' : '#fef3c7',
            color: currentRouting.external_submission_confirmed ? '#14532d' : '#92400e',
          }}
        >
          {currentRouting.external_submission_confirmed ? (
            <>
              <CheckCircle2 size={14} aria-hidden="true" />
              {t('grievance.externalConfirmedBadge')}
            </>
          ) : (
            <>
              <ShieldAlert size={14} aria-hidden="true" />
              {t('grievance.externalNotConfirmedBadge')}
            </>
          )}
        </span>
      }
    >
      <div className="stack-md">
        <dl className="wizard-review-dl">
          <div className="wizard-review-row">
            <dt>{t('grievance.departmentAssignedLabel')}</dt>
            <dd>
              <strong>{currentRouting.department_name || '-'}</strong>
            </dd>
          </div>
          <div className="wizard-review-row">
            <dt>{t('grievance.authorityOfficeLabel')}</dt>
            <dd>{currentRouting.authority_office || '-'}</dd>
          </div>
          <div className="wizard-review-row">
            <dt>{t('grievance.externalStatusLabel')}</dt>
            <dd>
              {currentRouting.external_submission_confirmed
                ? `${t('grievance.externalConfirmedBadge')} (${currentRouting.external_reference_number || currentRouting.external_channel})`
                : t('grievance.externalNotConfirmedBadge')}
            </dd>
          </div>
        </dl>

        {!currentRouting.external_integration_available && (
          <Alert variant="warning" title={t('grievance.honestDisclaimerTitle')}>
            {t('grievance.honestDisclaimerBody')}
          </Alert>
        )}

        <div className="cluster" style={{ flexWrap: 'wrap', gap: '0.6rem' }}>
          <a href={reportHref('txt')} download={`complaint-${trackingCode}.txt`} style={{ textDecoration: 'none' }}>
            <Button type="button" size="sm" variant="secondary" leftIcon={<Download size={15} />}>
              {t('grievance.downloadReportBtn')}
            </Button>
          </a>
          <a href={reportHref('json')} download={`complaint-${trackingCode}.json`} style={{ textDecoration: 'none' }}>
            <Button type="button" size="sm" variant="outline" leftIcon={<FileCheck2 size={15} />}>
              {t('grievance.downloadReportJsonBtn')}
            </Button>
          </a>
        </div>

        <div className="trk-meta-box">
          <strong style={{ display: 'block', marginBottom: '0.4rem', fontSize: 'var(--text-sm)' }}>
            {t('grievance.officialChannelsHeading')}
          </strong>
          <ul style={{ margin: 0, paddingLeft: '1.1rem', display: 'grid', gap: '0.35rem', fontSize: 'var(--text-sm)' }}>
            {channels.map((ch) => (
              <li key={ch.id || ch.name}>
                <a
                  href={ch.portal_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontWeight: 600, color: 'var(--color-primary-active)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                >
                  <span>{ch.name}</span>
                  <ExternalLink size={13} aria-hidden="true" />
                </a>
                {ch.helpline ? ` — Helpline: ${ch.helpline}` : ''}
              </li>
            ))}
          </ul>
          <div className="cluster" style={{ marginTop: '0.55rem', flexWrap: 'wrap', gap: '0.65rem' }}>
            {helplines.map((hl) => (
              <span key={hl.name} className="ev-limit-pill">
                <PhoneCall size={13} aria-hidden="true" />
                {hl.name}: <strong>{hl.number}</strong>
              </span>
            ))}
          </div>
        </div>

        {allowConfirmation && !currentRouting.external_submission_confirmed && (
          <form onSubmit={handleConfirmExternal} className="trk-meta-box stack-sm" noValidate>
            <strong style={{ fontSize: 'var(--text-sm)' }}>{t('grievance.confirmExternalHeading')}</strong>
            {confirmError && <Alert variant="danger">{confirmError}</Alert>}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '0.65rem' }}>
              <Dropdown
                label={t('grievance.externalChannelLabel')}
                value={extChannel}
                onChange={(e) => setExtChannel(e.target.value)}
                options={[
                  { value: 'tn_cm_helpline', label: 'Tamil Nadu CM Helpline (cmhelpline.tnega.org)' },
                  { value: 'tnstc_grievance', label: 'TNSTC Grievance Portal (tnstc.gov.in)' },
                  { value: 'mtc_chennai', label: 'MTC Chennai Grievance (mtcbus.tn.gov.in)' },
                  { value: 'tnsta_rto', label: 'State Transport Authority / RTO (tnsta.gov.in)' },
                  { value: 'manual_depot', label: 'Submitted in Person at Bus Depot' },
                ]}
              />
              <Input
                label={t('grievance.externalRefLabel')}
                value={extRef}
                onChange={(e) => setExtRef(e.target.value)}
                placeholder={t('grievance.externalRefPlaceholder')}
                required
              />
            </div>
            <Input
              label={t('grievance.externalNotesLabel')}
              value={extNotes}
              onChange={(e) => setExtNotes(e.target.value)}
            />
            <div>
              <Button type="submit" size="sm" variant="primary" loading={confirming}>
                <CheckCircle2 size={15} aria-hidden="true" />
                <span>{t('grievance.confirmExternalBtn')}</span>
              </Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  );
}
