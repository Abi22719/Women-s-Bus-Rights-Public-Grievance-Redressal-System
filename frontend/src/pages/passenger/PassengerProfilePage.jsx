import { useCallback, useEffect, useState } from 'react';
import { Download, ShieldAlert, UserCheck } from 'lucide-react';
import { ErrorState } from '../../components/common/ErrorState';
import { LoadingState } from '../../components/common/LoadingState';
import { PageHeader } from '../../components/common/PageHeader';
import { Alert, Button, Card, Dropdown, Input } from '../../components/ui';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { translate } from '../../i18n';
import { translateApiError } from '../../i18n/errorTranslator';
import { useTranslation } from '../../i18n/useTranslation';
import { passengerService } from '../../services/passengerService';

export function PassengerProfilePage() {
  const { updateUserProfile } = useAuth();
  const { language, setLanguage, t } = useTranslation();
  const { showToast } = useToast();

  const [profile, setProfile] = useState(null);
  const [form, setForm] = useState({ full_name: '', email: '', preferred_language: 'en' });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deletionType, setDeletionType] = useState('account_deletion');
  const [deletionReason, setDeletionReason] = useState('');
  const [deletionRequests, setDeletionRequests] = useState([]);
  const [submittingDeletion, setSubmittingDeletion] = useState(false);
  const [errorObj, setErrorObj] = useState(null);

  const loadProfile = useCallback(() => {
    setLoading(true);
    setErrorObj(null);
    Promise.all([
      passengerService.getProfile(),
      passengerService.getDeletionRequests().catch(() => ({ data: { requests: [] } })),
    ])
      .then(([res, delRes]) => {
        const p = res.data?.profile || {};
        setProfile(p);
        setForm({
          full_name: p.full_name || '',
          email: p.email || '',
          preferred_language: p.preferred_language || 'en',
        });
        setDeletionRequests(delRes?.data?.requests || []);
      })
      .catch((err) => setErrorObj(err))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const res = await passengerService.updateProfile(form);
      const updated = res.data?.profile;
      setProfile(updated);
      let activeLang = language;
      if (updated) {
        updateUserProfile(updated);
        if (updated.preferred_language === 'en' || updated.preferred_language === 'ta') {
          activeLang = updated.preferred_language;
          setLanguage(updated.preferred_language);
        }
      }
      showToast({
        variant: 'success',
        title: translate(activeLang, 'passenger.profile.savedTitle'),
        message: translate(activeLang, 'passenger.profile.savedBody'),
      });
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('passenger.profile.errorTitle'),
        message: translateApiError(err, t),
      });
    } finally {
      setSaving(false);
    }
  };

  const handleExportData = async () => {
    setExporting(true);
    try {
      const res = await passengerService.exportMyData();
      const exportPayload = res.data?.export || res.data || {};
      if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `women-bus-rights-data-export.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      }
      showToast({
        variant: 'success',
        title: t('passenger.profile.exportSuccessTitle'),
        message: t('passenger.profile.exportSuccessBody'),
      });
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('passenger.profile.errorTitle'),
        message: translateApiError(err, t),
      });
    } finally {
      setExporting(false);
    }
  };

  const handleDeletionRequest = async (event) => {
    event.preventDefault();
    setSubmittingDeletion(true);
    try {
      const res = await passengerService.requestAccountDeletion({
        request_type: deletionType,
        reason: deletionReason,
      });
      if (res.data?.request) {
        setDeletionRequests((prev) => [res.data.request, ...prev]);
      }
      setDeletionReason('');
      showToast({
        variant: 'success',
        title: t('passenger.profile.deletionSubmittedTitle'),
        message: t('passenger.profile.deletionSubmittedBody'),
      });
    } catch (err) {
      showToast({
        variant: 'danger',
        title: t('passenger.profile.errorTitle'),
        message: translateApiError(err, t),
      });
    } finally {
      setSubmittingDeletion(false);
    }
  };

  if (loading) return <LoadingState message={t('passenger.profile.loading')} />;
  if (errorObj) {
    return (
      <ErrorState
        title={t('passenger.errorTitle')}
        message={translateApiError(errorObj, t)}
        onRetry={loadProfile}
      />
    );
  }

  return (
    <div className="stack-lg" style={{ maxWidth: '680px' }}>
      <PageHeader
        eyebrow={t('passenger.nav.profile')}
        title={t('passenger.profile.title')}
        subtitle={t('passenger.profile.subtitle')}
      />

      <Alert variant="info" title={t('passenger.profile.privacyTitle')}>
        {t('passenger.profile.privacyBody')}
      </Alert>

      <Card
        title={t('passenger.profile.cardTitle')}
        headerActions={<UserCheck size={20} color="var(--color-primary)" aria-hidden="true" />}
      >
        <form onSubmit={handleSubmit} className="stack-md" noValidate>
          <Input
            label={t('auth.fullNameLabel')}
            value={form.full_name}
            onChange={(e) => setForm((p) => ({ ...p, full_name: e.target.value }))}
            required
          />

          <Input
            label={t('auth.phoneRequiredLabel')}
            value={profile?.phone || ''}
            disabled
            helperText={t('passenger.profile.phoneLockedHelper')}
          />

          <Input
            label={t('auth.emailOptionalLabel')}
            type="email"
            value={form.email}
            onChange={(e) => setForm((p) => ({ ...p, email: e.target.value }))}
          />

          <Dropdown
            label={t('auth.preferredLangLabel')}
            value={form.preferred_language}
            onChange={(e) => setForm((p) => ({ ...p, preferred_language: e.target.value }))}
            options={[
              { value: 'en', label: t('common.english') },
              { value: 'ta', label: t('common.tamil') },
            ]}
            required
          />

          <Button type="submit" variant="primary" loading={saving}>
            {t('passenger.profile.saveBtn')}
          </Button>
        </form>
      </Card>

      <Card
        title={t('passenger.profile.privacyControlsTitle')}
        headerActions={<ShieldAlert size={20} color="var(--color-primary)" aria-hidden="true" />}
      >
        <div className="stack-md">
          <p style={{ margin: 0 }}>{t('passenger.profile.privacyControlsBody')}</p>

          <div>
            <Button
              type="button"
              variant="outline"
              leftIcon={<Download size={16} />}
              onClick={handleExportData}
              loading={exporting}
            >
              {t('passenger.profile.exportDataBtn')}
            </Button>
          </div>

          {deletionRequests.some((r) => r.status === 'pending_review') && (
            <Alert variant="warning">
              {t('passenger.profile.deletionPendingBadge', {
                type: deletionRequests.find((r) => r.status === 'pending_review')?.request_type || 'account_deletion',
              })}
            </Alert>
          )}

          <form onSubmit={handleDeletionRequest} className="stack-sm">
            <Dropdown
              label={t('passenger.profile.deletionTypeLabel')}
              value={deletionType}
              onChange={(e) => setDeletionType(e.target.value)}
              options={[
                { value: 'account_deletion', label: t('passenger.profile.deletionTypeAccount') },
                { value: 'anonymization', label: t('passenger.profile.deletionTypeAnonymize') },
              ]}
            />
            <Input
              label={t('passenger.profile.deletionReasonLabel')}
              value={deletionReason}
              placeholder={t('passenger.profile.deletionReasonPlaceholder')}
              onChange={(e) => setDeletionReason(e.target.value)}
            />
            <div>
              <Button type="submit" variant="danger" size="sm" loading={submittingDeletion}>
                {t('passenger.profile.deletionSubmitBtn')}
              </Button>
            </div>
          </form>
        </div>
      </Card>
    </div>
  );
}
