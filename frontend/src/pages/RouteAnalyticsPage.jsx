import { PageHeader } from '../components/common/PageHeader';
import { RouteAnalyticsDashboard } from '../components/analytics/RouteAnalyticsDashboard';
import { useTranslation } from '../i18n/useTranslation';

export function RouteAnalyticsPage() {
  const { t } = useTranslation();

  return (
    <div className="container anl-shell">
      <div className="stack-lg">
        <PageHeader
          eyebrow={t('analyticsPage.eyebrow')}
          title={t('analyticsPage.title')}
          subtitle={t('analyticsPage.subtitle')}
        />
        <RouteAnalyticsDashboard />
      </div>
    </div>
  );
}
