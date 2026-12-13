import { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';
import { Outlet } from 'react-router-dom';
import { useTranslation } from '../../i18n/useTranslation';
import { Footer } from './Footer';
import { Navbar } from './Navbar';
import { SkipLink } from './SkipLink';
import { MusicPlayer } from '../accessibility/MusicPlayer';
import { VoiceAssistantDock } from '../voice/VoiceAssistantDock';

export function MainLayout() {
  const { t } = useTranslation();
  const [isOffline, setIsOffline] = useState(
    typeof navigator !== 'undefined' && navigator.onLine === false
  );

  useEffect(() => {
    const handleOffline = () => setIsOffline(true);
    const handleOnline = () => setIsOffline(false);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  return (
    <div className="app-shell">
      <SkipLink targetId="main-content" />
      <Navbar />
      {isOffline && (
        <div className="offline-status-banner" role="alert" aria-live="assertive">
          <div className="container offline-status-banner__inner">
            <WifiOff size={18} aria-hidden="true" />
            <strong>{t('errors.offlineBannerTitle')}:</strong>
            <span>{t('errors.offlineBannerBody')}</span>
          </div>
        </div>
      )}
      <main id="main-content" className="main-content" tabIndex={-1}>
        <Outlet />
      </main>
      <Footer />
      <VoiceAssistantDock />
      <MusicPlayer />
    </div>
  );
}
