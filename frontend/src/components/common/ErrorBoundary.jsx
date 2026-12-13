import { Component } from 'react';
import { useTranslation } from '../../i18n/useTranslation';
import { Alert } from '../ui/Alert';
import { Button } from '../ui/Button';

function ErrorBoundaryFallback({ errorMessage }) {
  const { t } = useTranslation();
  return (
    <div className="container" style={{ paddingBlock: 'var(--space-12)' }}>
      <Alert variant="danger" title={t('errors.appBoundaryTitle')}>
        <div className="stack-sm">
          <p style={{ margin: 0 }}>{errorMessage || t('errors.genericMessage')}</p>
          <div>
            <Button variant="primary" size="sm" onClick={() => window.location.reload()}>
              {t('common.reloadPage')}
            </Button>
          </div>
        </div>
      </Alert>
    </div>
  );
}

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, errorMessage: error?.message || '' };
  }

  render() {
    if (this.state.hasError) {
      return <ErrorBoundaryFallback errorMessage={this.state.errorMessage} />;
    }

    return this.props.children;
  }
}
