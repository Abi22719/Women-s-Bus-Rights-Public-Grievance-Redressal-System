import { useTranslation } from '../../i18n/useTranslation';
import { Spinner } from '../ui/Spinner';

export function LoadingState({ message }) {
  const { t } = useTranslation();
  const resolvedMessage = message || t('common.loading');

  return (
    <div
      className="container"
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 'var(--space-3)',
        paddingBlock: 'var(--space-12)',
      }}
      role="status"
      aria-live="polite"
    >
      <Spinner size="lg" label={resolvedMessage} />
      <p style={{ margin: 0, fontWeight: 600 }}>{resolvedMessage}</p>
    </div>
  );
}
