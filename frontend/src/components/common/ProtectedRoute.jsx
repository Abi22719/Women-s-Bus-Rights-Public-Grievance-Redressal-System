import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTranslation } from '../../i18n/useTranslation';
import { ErrorStatusPage } from '../../pages/ErrorStatusPage';
import { LoadingState } from './LoadingState';

export function ProtectedRoute({ children, allowedRoles = [] }) {
  const { isAuthenticated, role, authLoading } = useAuth();
  const { t } = useTranslation();
  const location = useLocation();

  if (authLoading) {
    return <LoadingState message={t('auth.verifyingAccess')} />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (allowedRoles.length > 0 && !allowedRoles.includes(role)) {
    const requiredText = allowedRoles.map((r) => t(`roles.${r}`)).join(' / ');
    return (
      <div className="container" role="alert">
        <ErrorStatusPage
          variant="unauthorized"
          titleOverride={t('auth.accessRestrictedTitle')}
          detailMessage={t('auth.accessRestrictedBody', {
            role: t(`roles.${role}`),
            required: requiredText,
          })}
        />
      </div>
    );
  }

  return children;
}
