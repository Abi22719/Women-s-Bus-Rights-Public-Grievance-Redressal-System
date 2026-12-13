import { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  Bell,
  FilePlus2,
  FolderOpen,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  Mic,
  Search,
  User,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTranslation } from '../../i18n/useTranslation';
import './PassengerLayout.css';

export function PassengerLayout() {
  const { user, logout } = useAuth();
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!drawerOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const sidebarItems = [
    { to: '/dashboard', label: t('passenger.nav.overview'), icon: LayoutDashboard, end: true },
    { to: '/dashboard/register', label: t('passenger.nav.register'), icon: FilePlus2 },
    { to: '/dashboard/complaints', label: t('passenger.nav.myComplaints'), icon: FolderOpen },
    { to: '/dashboard/track', label: t('passenger.nav.track'), icon: Search },
    { to: '/dashboard/notifications', label: t('passenger.nav.notifications'), icon: Bell },
    { to: '/dashboard/voice', label: t('passenger.nav.voice'), icon: Mic },
    { to: '/dashboard/profile', label: t('passenger.nav.profile'), icon: User },
    { to: '/dashboard/help', label: t('passenger.nav.help'), icon: HelpCircle },
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const renderNav = (onSelect) => (
    <nav className="psg-sidebar__nav" aria-label={t('passenger.nav.sidebarLabel')}>
      {sidebarItems.map((item) => {
        const Icon = item.icon;
        return (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onSelect}
            className={({ isActive }) => `psg-sidebar__link ${isActive ? 'psg-sidebar__link--active' : ''}`}
          >
            <Icon size={18} aria-hidden="true" />
            <span>{item.label}</span>
          </NavLink>
        );
      })}
      <button type="button" className="psg-sidebar__logout" onClick={handleLogout}>
        <LogOut size={18} aria-hidden="true" />
        <span>{t('passenger.nav.logout')}</span>
      </button>
    </nav>
  );

  return (
    <div className="psg-shell">
      <div className="psg-mobile-bar">
        <button
          type="button"
          className="psg-mobile-bar__btn"
          onClick={() => setDrawerOpen(true)}
          aria-expanded={drawerOpen}
          aria-controls="passenger-mobile-sidebar"
        >
          <Menu size={18} aria-hidden="true" />
          <span>{t('passenger.nav.menuTitle')}</span>
        </button>
        <span className="psg-mobile-bar__user">{user?.full_name}</span>
      </div>

      <aside className="psg-sidebar psg-sidebar--desktop" aria-label={t('passenger.nav.sidebarLabel')}>
        <div className="psg-sidebar__profile">
          <span className="psg-sidebar__avatar" aria-hidden="true">
            {(user?.full_name || 'P').charAt(0).toUpperCase()}
          </span>
          <div className="psg-sidebar__meta">
            <strong>{user?.full_name || t('roles.citizen')}</strong>
            <span>{user?.phone || user?.email}</span>
          </div>
        </div>
        {renderNav(undefined)}
      </aside>

      {drawerOpen && (
        <div
          className="psg-drawer-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDrawerOpen(false);
          }}
        >
          <aside
            id="passenger-mobile-sidebar"
            className="psg-sidebar psg-sidebar--mobile"
            role="dialog"
            aria-modal="true"
            aria-label={t('passenger.nav.sidebarLabel')}
          >
            <div className="psg-sidebar__mobile-head">
              <strong>{t('passenger.nav.menuTitle')}</strong>
              <button
                type="button"
                className="psg-sidebar__close"
                onClick={() => setDrawerOpen(false)}
                aria-label={t('nav.closeMenu')}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            {renderNav(() => setDrawerOpen(false))}
          </aside>
        </div>
      )}

      <div className="psg-workspace">
        <Outlet />
      </div>
    </div>
  );
}
