import { useState } from 'react';
import { Check, CheckCircle2, Copy, FileText, Home, Search } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { PageHeader } from '../components/common/PageHeader';
import { DepartmentRoutingCard } from '../components/complaints/DepartmentRoutingCard';
import { Alert, Button, Card, StatusBadge } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useTranslation } from '../i18n/useTranslation';
import './ComplaintsPage.css';

export const LAST_SUBMITTED_COMPLAINT_KEY = 'wbr_last_submitted_complaint';

export function readStoredSubmittedComplaint() {
  if (typeof window === 'undefined' || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(LAST_SUBMITTED_COMPLAINT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function ComplaintSuccessPage() {
  const { isAuthenticated } = useAuth();
  const { showToast } = useToast();
  const { language, t } = useTranslation();
  const location = useLocation();

  const receipt = location.state?.submittedResult || readStoredSubmittedComplaint();
  const [copiedCode, setCopiedCode] = useState(false);

  const trackingCode = receipt?.tracking_code || receipt?.complaint_id || '';

  const formatSummaryDate = (value) => {
    if (!value) return '-';
    const dt = new Date(value);
    if (Number.isNaN(dt.getTime())) return String(value);
    return dt.toLocaleString(language === 'ta' ? 'ta-IN' : 'en-IN', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const handleCopyComplaintId = async () => {
    if (!trackingCode) return;
    let copied = false;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(trackingCode);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied && typeof document !== 'undefined') {
      try {
        const el = document.createElement('textarea');
        el.value = trackingCode;
        el.setAttribute('readonly', '');
        el.style.position = 'absolute';
        el.style.left = '-9999px';
        document.body.appendChild(el);
        el.select();
        copied = document.execCommand?.('copy') || false;
        document.body.removeChild(el);
      } catch {
        copied = false;
      }
    }
    setCopiedCode(true);
    showToast({
      variant: 'success',
      title: t('complaints.wizard.copiedToastTitle'),
      message: t('complaints.wizard.copiedToastBody', { code: trackingCode }),
    });
    setTimeout(() => setCopiedCode(false), 2500);
  };

  if (!trackingCode) {
    return (
      <div className="container wizard-shell stack-lg">
        <PageHeader
          eyebrow={t('complaints.eyebrow')}
          title={t('complaints.successTitle')}
          subtitle={t('complaints.wizard.noSuccessStateBody')}
        />
        <Card>
          <div className="stack-md">
            <Alert variant="info" title={t('complaints.wizard.noSuccessStateTitle')}>
              {t('complaints.wizard.noSuccessStateBody')}
            </Alert>
            <div className="cluster">
              <Link to={isAuthenticated ? '/dashboard/register' : '/complaints'} style={{ textDecoration: 'none' }}>
                <Button variant="primary">{t('home.ctaRegister')}</Button>
              </Link>
              <Link to={isAuthenticated ? '/dashboard/track' : '/track'} style={{ textDecoration: 'none' }}>
                <Button variant="outline">{t('complaints.wizard.trackMyComplaintBtn')}</Button>
              </Link>
              <Link to="/" style={{ textDecoration: 'none' }}>
                <Button variant="outline" leftIcon={<Home size={16} />}>
                  {t('complaints.wizard.returnHomeBtn')}
                </Button>
              </Link>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const passengerName = receipt.is_anonymous
    ? t('complaints.wizard.anonymousValue')
    : receipt.reporter_name || t('complaints.wizard.anonymousValue');
  const resolvedCategory = receipt.category || '';
  const routeNumber = receipt.route_number || '-';
  const locationParts = [receipt.boarding_stop, receipt.town_area, receipt.district].filter(Boolean);
  const incidentLocation = locationParts.length > 0 ? locationParts.join(', ') : '-';
  const submittedAt = receipt.created_at || new Date().toISOString();
  const trackHref = `${isAuthenticated ? '/dashboard/track' : '/track'}?code=${encodeURIComponent(trackingCode)}`;
  const viewComplaintsHref = isAuthenticated
    ? '/dashboard/complaints'
    : `/track?code=${encodeURIComponent(trackingCode)}`;

  return (
    <div className="container wizard-shell stack-lg">
      <PageHeader
        eyebrow={t('complaints.eyebrow')}
        title={t('complaints.successTitle')}
        subtitle={t('complaints.wizard.successSubtitle')}
      />

      <Card className="wizard-success-card">
        <div className="stack-md">
          <div className="cluster" style={{ alignItems: 'center' }}>
            <CheckCircle2 size={32} color="var(--color-success, #15803d)" aria-hidden="true" />
            <h2 style={{ margin: 0, fontSize: 'var(--text-2xl)', color: 'var(--color-primary-dark)' }}>
              {t('complaints.successTitle')}
            </h2>
          </div>

          {receipt.duplicate_prevented && (
            <Alert variant="info" title={t('complaints.wizard.duplicatePreventedNote')}>
              {t('complaints.successBody', { code: trackingCode })}
            </Alert>
          )}

          <div className="wizard-tracking-box">
            <div>
              <span style={{ display: 'block', fontSize: 'var(--text-xs)', fontWeight: 700 }}>
                {t('complaints.wizard.trackingIdLabel')}
              </span>
              <span className="wizard-tracking-code">{trackingCode}</span>
            </div>
            <div className="cluster">
              <Button
                type="button"
                size="sm"
                variant="outline"
                leftIcon={copiedCode ? <Check size={14} /> : <Copy size={14} />}
                onClick={handleCopyComplaintId}
              >
                {copiedCode ? t('complaints.wizard.copiedIdBtn') : t('complaints.wizard.copyIdBtn')}
              </Button>
              <StatusBadge status={receipt.status || 'submitted'} />
            </div>
          </div>

          <p style={{ margin: 0 }}>{t('complaints.successBody', { code: trackingCode })}</p>

          <dl className="wizard-review-dl">
            <div className="wizard-review-row">
              <dt>{t('complaints.wizard.trackingIdLabel')}</dt>
              <dd>{trackingCode}</dd>
            </div>
            <div className="wizard-review-row">
              <dt>{t('auth.fullNameLabel')}</dt>
              <dd>{passengerName}</dd>
            </div>
            <div className="wizard-review-row">
              <dt>{t('complaints.wizard.steps.category')}</dt>
              <dd>{resolvedCategory ? t(`categories.${resolvedCategory}.title`) : '-'}</dd>
            </div>
            <div className="wizard-review-row">
              <dt>{t('complaints.routeLabel')}</dt>
              <dd>{routeNumber}</dd>
            </div>
            <div className="wizard-review-row">
              <dt>{t('complaints.wizard.incidentLocationLabel')}</dt>
              <dd>{incidentLocation}</dd>
            </div>
            <div className="wizard-review-row">
              <dt>{t('complaints.wizard.submissionDateLabel')}</dt>
              <dd>{formatSummaryDate(submittedAt)}</dd>
            </div>
            <div className="wizard-review-row">
              <dt>{t('complaints.wizard.complaintStatusLabel')}</dt>
              <dd>
                <StatusBadge status={receipt.status || 'submitted'} />
              </dd>
            </div>
          </dl>

          <div className="cluster" style={{ flexWrap: 'wrap', gap: '0.65rem' }}>
            <Link to={trackHref} style={{ textDecoration: 'none' }}>
              <Button variant="primary" leftIcon={<Search size={16} />}>
                {t('complaints.wizard.trackMyComplaintBtn')}
              </Button>
            </Link>
            <Link to={viewComplaintsHref} style={{ textDecoration: 'none' }}>
              <Button variant="secondary" leftIcon={<FileText size={16} />}>
                {t('complaints.wizard.viewMyComplaintsBtn')}
              </Button>
            </Link>
            <Link to="/" style={{ textDecoration: 'none' }}>
              <Button variant="outline" leftIcon={<Home size={16} />}>
                {t('complaints.wizard.returnHomeBtn')}
              </Button>
            </Link>
            <Button
              type="button"
              variant="outline"
              leftIcon={copiedCode ? <Check size={16} /> : <Copy size={16} />}
              onClick={handleCopyComplaintId}
            >
              {copiedCode ? t('complaints.wizard.copiedIdBtn') : t('complaints.wizard.copyIdBtn')}
            </Button>
          </div>
        </div>
      </Card>

      {receipt.department_routing && (
        <DepartmentRoutingCard
          trackingCode={trackingCode}
          routing={receipt.department_routing}
          receiptToken={receipt.receipt_token || ''}
          allowConfirmation
          onRoutingUpdated={(updatedRouting) => {
            try {
              if (typeof window !== 'undefined' && window.sessionStorage) {
                window.sessionStorage.setItem(
                  LAST_SUBMITTED_COMPLAINT_KEY,
                  JSON.stringify({ ...receipt, department_routing: updatedRouting })
                );
              }
            } catch {
              // ignore storage errors
            }
          }}
        />
      )}
    </div>
  );
}
