import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AccessibilityProvider } from './context/AccessibilityContext';
import { AuthProvider } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { VoiceAssistantProvider } from './context/VoiceAssistantContext';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { ProtectedRoute } from './components/common/ProtectedRoute';
import { MainLayout } from './components/layout/MainLayout';
import { PassengerLayout } from './components/layout/PassengerLayout';
import { HomePage } from './pages/HomePage';
import { DesignSystemPage } from './pages/DesignSystemPage';
import { ComplaintsPage } from './pages/ComplaintsPage';
import { ComplaintSuccessPage } from './pages/ComplaintSuccessPage';
import { TrackComplaintPage } from './pages/TrackComplaintPage';
import { RightsGuidePage } from './pages/RightsGuidePage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { VerifyEmailOtpPage } from './pages/VerifyEmailOtpPage';
import { ForgotPasswordPage } from './pages/ForgotPasswordPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { PrivacyPolicyPage } from './pages/PrivacyPolicyPage';
import { TermsPage } from './pages/TermsPage';
import { EvidenceHandlingPage } from './pages/EvidenceHandlingPage';
import { RouteAnalyticsPage } from './pages/RouteAnalyticsPage';
import { NotificationsCentrePage } from './pages/NotificationsCentrePage';
import { OfficerDashboardPage } from './pages/OfficerDashboardPage';
import { OfficerLoginPage } from './pages/OfficerLoginPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { PassengerOverviewPage } from './pages/passenger/PassengerOverviewPage';
import { PassengerComplaintsPage } from './pages/passenger/PassengerComplaintsPage';
import { PassengerComplaintDetailPage } from './pages/passenger/PassengerComplaintDetailPage';
import { PassengerNotificationsPage } from './pages/passenger/PassengerNotificationsPage';
import { PassengerVoicePage } from './pages/passenger/PassengerVoicePage';
import { PassengerProfilePage } from './pages/passenger/PassengerProfilePage';
import { PassengerHelpPage } from './pages/passenger/PassengerHelpPage';
import { ErrorStatusPage } from './pages/ErrorStatusPage';
import { NotFoundPage } from './pages/NotFoundPage';

export function AppRoutes() {
  return (
    <VoiceAssistantProvider>
      <Routes>
      <Route element={<MainLayout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/design-system" element={<DesignSystemPage />} />
        <Route path="/complaints" element={<ComplaintsPage />} />
        <Route path="/complaints/success" element={<ComplaintSuccessPage />} />
        <Route path="/track" element={<TrackComplaintPage />} />
        <Route path="/analytics" element={<RouteAnalyticsPage />} />
        <Route path="/rights" element={<RightsGuidePage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/officer/login" element={<OfficerLoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/verify-email" element={<VerifyEmailOtpPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/terms" element={<TermsPage />} />
        <Route path="/evidence-policy" element={<EvidenceHandlingPage />} />

        <Route
          path="/dashboard"
          element={
            <ProtectedRoute allowedRoles={['citizen', 'officer', 'admin']}>
              <PassengerLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<PassengerOverviewPage />} />
          <Route path="register" element={<ComplaintsPage />} />
          <Route path="complaints" element={<PassengerComplaintsPage />} />
          <Route path="complaints/success" element={<ComplaintSuccessPage />} />
          <Route path="complaints/:trackingCode" element={<PassengerComplaintDetailPage />} />
          <Route path="track" element={<TrackComplaintPage />} />
          <Route path="notifications" element={<PassengerNotificationsPage />} />
          <Route path="voice" element={<PassengerVoicePage />} />
          <Route path="profile" element={<PassengerProfilePage />} />
          <Route path="help" element={<PassengerHelpPage />} />
        </Route>

        <Route
          path="/notifications"
          element={
            <ProtectedRoute allowedRoles={['citizen', 'officer', 'admin']}>
              <NotificationsCentrePage />
            </ProtectedRoute>
          }
        />

        <Route
          path="/officer"
          element={
            <ProtectedRoute allowedRoles={['officer', 'admin']}>
              <OfficerDashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <ProtectedRoute allowedRoles={['admin']}>
              <AdminDashboardPage />
            </ProtectedRoute>
          }
        />
        <Route path="/unauthorized" element={<ErrorStatusPage variant="unauthorized" />} />
        <Route path="/error/:kind" element={<ErrorStatusPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
    </VoiceAssistantProvider>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AccessibilityProvider>
        <ToastProvider>
          <AuthProvider>
            <BrowserRouter>
              <AppRoutes />
            </BrowserRouter>
          </AuthProvider>
        </ToastProvider>
      </AccessibilityProvider>
    </ErrorBoundary>
  );
}
