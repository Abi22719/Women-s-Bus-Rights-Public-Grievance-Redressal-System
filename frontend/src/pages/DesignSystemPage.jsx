import { useState } from 'react';
import { CheckCircle2, ShieldAlert, Sparkles } from 'lucide-react';
import {
  Alert,
  Button,
  Card,
  Dropdown,
  Input,
  Modal,
  StatCard,
  StatusBadge,
  Table,
} from '../components/ui';
import { PageHeader } from '../components/common/PageHeader';
import { useToast } from '../context/ToastContext';
import { useTranslation } from '../i18n/useTranslation';

const SAMPLE_ROWS = [
  { id: 1, code: 'WBR-2026-0001', route: '21G', stop: 'Guindy', status: 'assigned' },
  { id: 2, code: 'WBR-2026-0002', route: '27B', stop: 'Vadapalani', status: 'urgent' },
  { id: 3, code: 'WBR-2026-0003', route: '47A', stop: 'Anna Nagar', status: 'resolved' },
];

export function DesignSystemPage() {
  const [modalOpen, setModalOpen] = useState(false);
  const [sampleInput, setSampleInput] = useState('');
  const [sampleSelect, setSampleSelect] = useState('seat_denial');
  const { showToast } = useToast();
  const { t } = useTranslation();

  return (
    <div className="container stack-lg">
      <PageHeader
        eyebrow={t('designSystem.eyebrow')}
        title={t('designSystem.title')}
        subtitle={t('designSystem.subtitle')}
      />

      <Card title="1. Buttons & Status Badges">
        <div className="stack-md">
          <div className="cluster">
            <Button variant="primary">Primary</Button>
            <Button variant="accent">Accent</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="danger">Danger</Button>
            <Button variant="primary" loading>
              {t('common.loading')}
            </Button>
          </div>

          <div className="cluster">
            <StatusBadge status="submitted" />
            <StatusBadge status="under_review" />
            <StatusBadge status="assigned" />
            <StatusBadge status="action_taken" />
            <StatusBadge status="resolved" />
            <StatusBadge status="urgent" />
          </div>
        </div>
      </Card>

      <div className="grid-2">
        <Card title="2. Form Inputs & Dropdowns">
          <div className="stack-md">
            <Input
              label={t('complaints.routeLabel')}
              placeholder={t('complaints.routePlaceholder')}
              value={sampleInput}
              onChange={(e) => setSampleInput(e.target.value)}
              required
            />
            <Input
              label={t('complaints.descLabel')}
              defaultValue="X"
              error={t('complaints.validation.descMinLength')}
            />
            <Dropdown
              label={t('complaints.categoryLabel')}
              value={sampleSelect}
              onChange={(e) => setSampleSelect(e.target.value)}
              options={[
                { value: 'seat_denial', label: t('categories.seat_denial.title') },
                { value: 'free_bus_refusal', label: t('categories.free_bus_refusal.title') },
                { value: 'bus_skip', label: t('categories.bus_skip.title') },
              ]}
              required
            />
          </div>
        </Card>

        <Card title="3. Alerts, Toasts & Modal">
          <div className="stack-md">
            <Alert variant="success" title={t('statuses.resolved')}>
              {t('complaints.successBody', { code: 'WBR-2026-0003' })}
            </Alert>
            <Alert variant="warning" title={t('statuses.under_review')}>
              {t('home.aboutAlertBody')}
            </Alert>
            <Alert variant="danger" title={t('statuses.urgent')}>
              {t('complaints.emergencyBody')}
            </Alert>
            <div className="cluster">
              <Button variant="primary" onClick={() => setModalOpen(true)}>
                {t('designSystem.modalTitle')}
              </Button>
              <Button
                variant="accent"
                onClick={() =>
                  showToast({
                    variant: 'info',
                    title: t('brand.title'),
                    message: t('a11y.voiceSummary'),
                  })
                }
              >
                {t('home.contactSendBtn')}
              </Button>
            </div>
          </div>
        </Card>
      </div>

      <div className="grid-3">
        <StatCard label={t('admin.totalComplaints')} value="1,284" icon={Sparkles} />
        <StatCard label={t('admin.resolvedCases')} value="91.4%" icon={CheckCircle2} />
        <StatCard label={t('admin.urgentCases')} value="7" trendTone="danger" icon={ShieldAlert} />
      </div>

      <Card title="4. Data Table">
        <Table
          caption={t('officer.tableCaption')}
          columns={[
            { key: 'code', header: t('officer.colTracking') },
            { key: 'route', header: t('officer.colRoute') },
            { key: 'stop', header: t('officer.colStop') },
            { key: 'status', header: t('officer.colStatus'), render: (r) => <StatusBadge status={r.status} /> },
          ]}
          data={SAMPLE_ROWS}
        />
      </Card>

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={t('designSystem.modalTitle')}
        description={t('designSystem.modalDesc')}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" onClick={() => setModalOpen(false)}>
              {t('common.confirm')}
            </Button>
          </>
        }
      >
        <p style={{ marginBottom: 0 }}>{t('designSystem.modalBody')}</p>
      </Modal>
    </div>
  );
}
