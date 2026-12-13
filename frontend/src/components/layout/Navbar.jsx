import { useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Languages, LogOut, Menu, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTranslation } from '../../i18n/useTranslation';
import { Button } from '../ui/Button';
import { AccessibilityToolbar } from '../accessibility/AccessibilityToolbar';
import { NotificationBell } from '../notifications/NotificationBell';
import { MobileMenu } from './MobileMenu';
import './Navbar.css';

export function Navbar() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { language, setLanguage, t } = useTranslation();
  const { user, role, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  const handleSectionLink = (sectionId) => (event) => {
    if (location.pathname === '/') {
      event.preventDefault();
      const target = document.getElementById(sectionId);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
      setMobileOpen(false);
    } else {
      navigate(`/#${sectionId}`);
      setMobileOpen(false);
    }
  };

  const navItems = [
    { to: '/', label: t('nav.home'), end: true },
    { to: '/#about', label: t('nav.about'), sectionId: 'about' },
    { to: '/complaints', label: t('nav.registerComplaint') },
    { to: '/track', label: t('nav.trackComplaint') },
    { to: '/analytics', label: t('nav.analyticsMap') },
    { to: '/rights', label: t('nav.awareness') },
    { to: '/#contact', label: t('nav.contact'), sectionId: 'contact' },
  ];

  if (user) {
    navItems.push({ to: '/dashboard', label: t('nav.myDashboard') });
  }
  if (role === 'officer' || role === 'admin') {
    navItems.push({ to: '/officer', label: t('nav.officerDesk') });
  }
  if (role === 'admin') {
    navItems.push({ to: '/admin', label: t('nav.admin') });
  }

  return (
    <header className="site-header">
      <AccessibilityToolbar />

      <div className="site-nav-wrap">
        <div className="container site-nav">
          <Link to="/" className="site-brand">
            <span className="site-brand__mark" aria-hidden="true">
              <ShieldCheck size={24} />
            </span>
            <span className="site-brand__text">
              <span className="site-brand__title">{t('brand.title')}</span>
              <span className="site-brand__sub tamil-text">{t('brand.tamilTitle')}</span>
            </span>
          </Link>

          <nav className="site-nav__links" aria-label={t('nav.primaryNavLabel')}>
            {navItems.map((item) =>
              item.sectionId ? (
                <a
                  key={item.to}
                  href={item.to}
                  onClick={handleSectionLink(item.sectionId)}
                  className="site-nav__link"
                >
                  {item.label}
                </a>
              ) : (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `site-nav__link ${isActive ? 'site-nav__link--active' : ''}`
                  }
                >
                  {item.label}
                </NavLink>
              )
            )}
          </nav>

          <div className="site-nav__actions">
            <div className="site-nav__lang-switch" role="group" aria-label="Language selection">
              <Languages size={15} className="site-nav__lang-icon" aria-hidden="true" />
              <button
                type="button"
                className={`site-nav__lang-opt ${language === 'en' ? 'site-nav__lang-opt--active' : ''}`}
                onClick={() => setLanguage('en')}
                aria-pressed={language === 'en'}
                aria-label={t('nav.switchToEn')}
              >
                {t('common.english')}
              </button>
              <button
                type="button"
                className={`site-nav__lang-opt tamil-text ${language === 'ta' ? 'site-nav__lang-opt--active' : ''}`}
                onClick={() => setLanguage('ta')}
                aria-pressed={language === 'ta'}
                aria-label={t('nav.switchToTa')}
              >
                {t('common.tamil')}
              </button>
            </div>

            {user ? (
              <div className="site-nav__user">
                <NotificationBell />
                <span className="site-nav__role-pill">{t(`roles.${user.role}`)}</span>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<LogOut size={15} />}
                  onClick={logout}
                >
                  {t('nav.signOut')}
                </Button>
              </div>
            ) : (
              <div className="site-nav__auth-btns">
                <Link to="/login" className="site-nav__auth-link">
                  <Button variant="outline" size="sm">
                    {t('nav.login')}
                  </Button>
                </Link>
                <Link to="/register" className="site-nav__auth-link">
                  <Button variant="primary" size="sm">
                    {t('nav.register')}
                  </Button>
                </Link>
              </div>
            )}

            <button
              type="button"
              className="site-nav__hamburger"
              onClick={() => setMobileOpen(true)}
              aria-expanded={mobileOpen}
              aria-controls="mobile-navigation-drawer"
              aria-label={t('nav.openMenu')}
            >
              <Menu size={22} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <MobileMenu
        isOpen={mobileOpen}
        onClose={() => setMobileOpen(false)}
        navItems={navItems}
        onSectionClick={handleSectionLink}
        user={user}
        onLogout={logout}
      />
    </header>
  );
}
