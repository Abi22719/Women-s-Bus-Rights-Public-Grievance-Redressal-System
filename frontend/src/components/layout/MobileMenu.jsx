import { useEffect, useRef } from 'react';
import { Link, NavLink } from 'react-router-dom';
import { LogOut, ShieldCheck, X } from 'lucide-react';
import { useTranslation } from '../../i18n/useTranslation';
import { Button } from '../ui/Button';
import './MobileMenu.css';

export function MobileMenu({ isOpen, onClose, navItems, onSectionClick, user, onLogout }) {
  const closeBtnRef = useRef(null);
  const { language, setLanguage, t } = useTranslation();

  useEffect(() => {
    if (!isOpen) return undefined;
    closeBtnRef.current?.focus();

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="mobile-drawer-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        id="mobile-navigation-drawer"
        className="mobile-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={t('nav.mobileNavLabel')}
      >
        <div className="mobile-drawer__header">
          <div className="mobile-drawer__brand">
            <ShieldCheck size={22} aria-hidden="true" />
            <div style={{ display: 'flex', flexDirection: 'column' }}>
              <span>{t('brand.title')}</span>
              <span className="tamil-text" style={{ fontSize: '0.72rem', color: 'var(--color-ink-muted)' }}>
                {t('brand.tamilTitle')}
              </span>
            </div>
          </div>
          <button
            ref={closeBtnRef}
            type="button"
            className="mobile-drawer__close"
            onClick={onClose}
            aria-label={t('nav.closeMenu')}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        <nav className="mobile-drawer__nav" aria-label={t('nav.mobileNavLabel')}>
          {navItems.map((item) =>
            item.sectionId ? (
              <a
                key={item.to}
                href={item.to}
                onClick={onSectionClick(item.sectionId)}
                className="mobile-drawer__link"
              >
                {item.label}
              </a>
            ) : (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onClose}
                className={({ isActive }) =>
                  `mobile-drawer__link ${isActive ? 'mobile-drawer__link--active' : ''}`
                }
              >
                {item.label}
              </NavLink>
            )
          )}
        </nav>

        <div className="mobile-drawer__footer stack-sm">
          <div className="grid-2" style={{ gap: 'var(--space-2)' }} role="group" aria-label="Mobile language switch">
            <Button
              variant={language === 'en' ? 'primary' : 'outline'}
              size="sm"
              fullWidth
              onClick={() => setLanguage('en')}
              aria-pressed={language === 'en'}
            >
              {t('common.english')}
            </Button>
            <Button
              variant={language === 'ta' ? 'primary' : 'outline'}
              size="sm"
              fullWidth
              onClick={() => setLanguage('ta')}
              aria-pressed={language === 'ta'}
            >
              {t('common.tamil')}
            </Button>
          </div>

          {user ? (
            <div className="stack-sm">
              <p className="mobile-drawer__user">
                {t('nav.signedInAs', { name: user.full_name, role: t(`roles.${user.role}`) })}
              </p>
              <Button
                variant="outline"
                fullWidth
                leftIcon={<LogOut size={16} />}
                onClick={() => {
                  onLogout();
                  onClose();
                }}
              >
                {t('nav.signOut')}
              </Button>
            </div>
          ) : (
            <div className="grid-2" style={{ gap: 'var(--space-2)' }}>
              <Link to="/login" onClick={onClose} className="mobile-drawer__cta">
                <Button variant="outline" fullWidth>
                  {t('nav.login')}
                </Button>
              </Link>
              <Link to="/register" onClick={onClose} className="mobile-drawer__cta">
                <Button variant="primary" fullWidth>
                  {t('nav.register')}
                </Button>
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
