import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTranslation } from '../../i18n/useTranslation';
import { notificationsService } from '../../services/notificationsService';
import './NotificationBell.css';

export function NotificationBell() {
  const { user } = useAuth();
  const { t } = useTranslation();

  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);

  const loadNotifications = useCallback(async () => {
    if (!user) return;
    try {
      const res = await notificationsService.listNotifications();
      const data = res?.data || {};
      if (Array.isArray(data.notifications)) {
        setItems(data.notifications);
        setUnreadCount(Number(data.unread_count || 0));
      }
    } catch {
      // Keep quiet on transient poll or unmocked test fetches
    }
  }, [user]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  if (!user) return null;

  const handleMarkRead = async (id) => {
    try {
      await notificationsService.markRead(id);
      setItems((prev) => prev.map((it) => (it.id === id ? { ...it, is_read: true } : it)));
      setUnreadCount((prev) => Math.max(0, prev - 1));
    } catch {
      // ignore
    }
  };

  const handleMarkAll = async () => {
    try {
      await notificationsService.markAllRead();
      setItems((prev) => prev.map((it) => ({ ...it, is_read: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  };

  return (
    <div className="ntf-bell-wrap">
      <button
        type="button"
        className="ntf-bell-btn"
        aria-label={t('notifCentre.bellAriaLabel')}
        aria-expanded={open}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) loadNotifications();
        }}
      >
        <Bell size={18} aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="ntf-badge" aria-label={t('notifCentre.unreadBadgeAria', { count: unreadCount })}>
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="ntf-popover" role="region" aria-label={t('notifCentre.title')}>
          <div className="ntf-popover__head">
            <strong style={{ fontSize: 'var(--text-sm)' }}>
              {t('notifCentre.title')} ({unreadCount})
            </strong>
            {unreadCount > 0 && (
              <button
                type="button"
                className="btn-link"
                onClick={handleMarkAll}
                style={{ fontSize: 'var(--text-xs)', display: 'inline-flex', alignItems: 'center', gap: '4px', border: 'none', background: 'none', color: 'var(--color-primary)', cursor: 'pointer', fontWeight: 700 }}
              >
                <CheckCheck size={14} aria-hidden="true" />
                <span>{t('notifCentre.markAllBtn')}</span>
              </button>
            )}
          </div>

          {items.length === 0 ? (
            <p style={{ padding: 'var(--space-4)', margin: 0, fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)' }}>
              {t('notifCentre.emptyBody')}
            </p>
          ) : (
            <ul className="ntf-popover__list">
              {items.slice(0, 6).map((item) => (
                <li
                  key={item.id}
                  className={`ntf-popover__item ${!item.is_read ? 'ntf-popover__item--unread' : ''}`}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem' }}>
                    <strong style={{ fontSize: 'var(--text-xs)' }}>{item.title}</strong>
                    {!item.is_read && (
                      <button
                        type="button"
                        onClick={() => handleMarkRead(item.id)}
                        style={{ border: 'none', background: 'none', color: 'var(--color-primary)', fontSize: '0.72rem', fontWeight: 700, cursor: 'pointer' }}
                      >
                        {t('notifCentre.markReadBtn')}
                      </button>
                    )}
                  </div>
                  <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--color-ink-muted)' }}>
                    {item.preview_text}
                  </p>
                </li>
              ))}
            </ul>
          )}

          <div className="ntf-popover__foot">
            <Link
              to="/notifications"
              onClick={() => setOpen(false)}
              style={{ fontSize: 'var(--text-xs)', fontWeight: 700, color: 'var(--color-primary)' }}
            >
              {t('notifCentre.openCentreLink')}
            </Link>
            <button
              type="button"
              onClick={() => setOpen(false)}
              style={{ border: 'none', background: 'none', fontSize: 'var(--text-xs)', color: 'var(--color-ink-muted)', cursor: 'pointer' }}
            >
              {t('common.closeDialog')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
