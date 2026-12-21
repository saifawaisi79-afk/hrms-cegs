'use client';

import React, { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, m } from 'framer-motion';
import { Menu, X, ChevronDown, ShieldAlert } from 'lucide-react';
import { MOTION_DURATIONS, MOTION_EASE } from '@/lib/motion';
import { useApp } from '@/contexts/AppContext';
import { IC } from '@/components/hrms/HrmsLegacy';
import { isNavGroupActive } from '@/lib/nav';
import { NavDropdown } from './NavDropdown';
import { CompanyVisitHeaderStatus } from '@/components/attendance/CompanyVisitHeaderStatus';
import { TeamVisitsHeaderCapsule } from '@/components/attendance/TeamVisitsMonitor';

function MobileNavSection({ title, items, onNavigate }) {
  const [open, setOpen] = useState(true);
  if (!items?.length) return null;
  return (
    <div className="mobile-nav-section">
      <button
        type="button"
        className="mobile-nav-section-btn"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span>{title}</span>
        <ChevronDown
          size={18}
          style={{
            transform: open ? 'rotate(180deg)' : 'none',
            transition: 'transform var(--m-dur-base, 200ms) var(--m-ease-enter, cubic-bezier(0.16, 1, 0.3, 1))',
          }}
        />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <m.div
            key="mobile-nav-links"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: MOTION_DURATIONS.base, ease: MOTION_EASE.enter }}
            style={{ overflow: 'hidden' }}
          >
            <div className="mobile-nav-links">
              {items.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="mobile-nav-link"
                  onClick={onNavigate}
                >
                  <IC n={item.icon} s={16} />
                  <span>{item.label}</span>
                </Link>
              ))}
            </div>
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function AppHeader() {
  const {
    user,
    db,
    save,
    nav,
    unread,
    unreadMsgCount,
    setShowMessengerInbox,
    setShowLogoutModal,
    navigate,
  } = useApp();
  const pathname = usePathname();
  const [activeDropdown, setActiveDropdown] = useState(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const dropdownTimeoutRef = useRef(null);

  const handleMouseEnterDropdown = (name) => {
    if (dropdownTimeoutRef.current) clearTimeout(dropdownTimeoutRef.current);
    setActiveDropdown(name);
  };

  const handleMouseLeaveDropdown = () => {
    dropdownTimeoutRef.current = setTimeout(() => setActiveDropdown(null), 150);
  };

  const toggleDropdown = (name) => {
    if (dropdownTimeoutRef.current) clearTimeout(dropdownTimeoutRef.current);
    setActiveDropdown((prev) => (prev === name ? null : name));
  };

  useEffect(() => {
    setMobileOpen(false);
    setActiveDropdown(null);
  }, [pathname]);

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileOpen]);

  const initials = (user?.name || 'U')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const avatarSrc = user?.avatar_url || user?.avatar;
  const isSuperAdmin = String(user?.role || '').toLowerCase() === 'super_admin';
  const [reqActionsCount, setReqActionsCount] = useState(0);
  const prevUnreadRef = useRef(unread);
  const [bellWiggling, setBellWiggling] = useState(false);

  useEffect(() => {
    if (unread > prevUnreadRef.current) {
      setBellWiggling(true);
      const t = setTimeout(() => setBellWiggling(false), 500);
      prevUnreadRef.current = unread;
      return () => clearTimeout(t);
    }
    prevUnreadRef.current = unread;
    return undefined;
  }, [unread]);

  useEffect(() => {
    if (!isSuperAdmin || typeof window === 'undefined') return undefined;
    const onCount = (e) => {
      const total = Number(e?.detail?.total);
      if (Number.isFinite(total)) setReqActionsCount(total);
    };
    window.addEventListener('hrms:required-actions-count', onCount);
    return () => window.removeEventListener('hrms:required-actions-count', onCount);
  }, [isSuperAdmin]);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [avatarSrc]);

  const showAvatarImg = Boolean(
    avatarSrc &&
      typeof avatarSrc === 'string' &&
      avatarSrc.trim() &&
      !avatarLoadError
  );

  const closeMobile = () => setMobileOpen(false);

  return (
    <>
      <header className="cegs-header app-header">
        <div className="header-left">
          <button
            type="button"
            className="nav-mobile-toggle"
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
            aria-controls="mobile-nav-drawer"
            onClick={() => setMobileOpen((v) => !v)}
          >
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div
            className="cegs-logo-capsule"
            onClick={() => setShowLogoutModal(true)}
            style={{ cursor: 'pointer' }}
            title="Click logo to log out"
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter') setShowLogoutModal(true);
            }}
          >
            CEGS<span>OS</span>
          </div>
        </div>

        <div className="header-center desktop-nav">
          <nav className="nav-capsule-bar" aria-label="Primary">
            <NavDropdown
              id="main"
              label="Main"
              items={nav.main}
              active={activeDropdown === 'main' || isNavGroupActive(pathname, nav.main)}
              open={activeDropdown === 'main'}
              onEnter={() => handleMouseEnterDropdown('main')}
              onLeave={handleMouseLeaveDropdown}
              onToggle={() => toggleDropdown('main')}
              onNavigate={closeMobile}
            />
            <NavDropdown
              id="campaign"
              label="Campaign Hub"
              items={nav.campaign}
              active={activeDropdown === 'campaign' || isNavGroupActive(pathname, nav.campaign)}
              open={activeDropdown === 'campaign'}
              onEnter={() => handleMouseEnterDropdown('campaign')}
              onLeave={handleMouseLeaveDropdown}
              onToggle={() => toggleDropdown('campaign')}
              onNavigate={closeMobile}
            />
            <NavDropdown
              id="billing"
              label="Billing & Support"
              items={nav.billing}
              active={activeDropdown === 'billing' || isNavGroupActive(pathname, nav.billing)}
              open={activeDropdown === 'billing'}
              onEnter={() => handleMouseEnterDropdown('billing')}
              onLeave={handleMouseLeaveDropdown}
              onToggle={() => toggleDropdown('billing')}
              onNavigate={closeMobile}
            />
            <Link
              href={nav.itSupport.href}
              className={`nav-capsule-btn nav-capsule-link ${pathname.startsWith('/it/') ? 'active' : ''}`}
              onClick={closeMobile}
            >
              <IC n="help" s={14} />
              <span>{nav.itSupport.label}</span>
            </Link>
          </nav>
        </div>

        <div className="header-right">
          {/* Today's Status: Company Visit > Back to Office */}
          <CompanyVisitHeaderStatus currentUser={user} db={db} save={save} />

          {/* HR & Finance: Office Visits Tracker Capsule (Shows who left & returned) */}
          <TeamVisitsHeaderCapsule db={db} currentUser={user} />

          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined') {
                  window.dispatchEvent(new CustomEvent('hrms:open-required-actions'));
                }
              }}
              title="Open Today's Required Actions for Super Admin"
              aria-label="Required Actions"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '6px 12px',
                borderRadius: 99,
                border: reqActionsCount > 0 ? '1px solid #FCA5A5' : '1px solid #CBD5E1',
                background: reqActionsCount > 0 ? '#FEF2F2' : '#F8FAFC',
                color: reqActionsCount > 0 ? '#B91C1C' : '#334155',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <ShieldAlert size={14} />
              <span>Actions</span>
              {reqActionsCount > 0 && (
                <span
                  key={`req-${reqActionsCount}`}
                  className="m-badge-pop"
                  style={{
                    background: '#DC2626',
                    color: '#FFFFFF',
                    borderRadius: 99,
                    padding: '1px 6px',
                    fontSize: 10.5,
                    fontWeight: 900,
                    lineHeight: 1.3,
                  }}
                >
                  {reqActionsCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            className="hdr-icon-btn hdr-settings-btn"
            title="Settings"
            aria-label="Settings"
            onClick={() => navigate('settings')}
          >
            <IC n="settings" s={16} />
          </button>
          <button
            type="button"
            className="hdr-icon-btn"
            title="Team messenger"
            aria-label="Open messenger"
            onClick={() => setShowMessengerInbox(true)}
          >
            <IC n="message" s={16} />
            {unreadMsgCount > 0 && (
              <span key={`msg-${unreadMsgCount}`} className="hdr-badge m-badge-pop">
                {unreadMsgCount}
              </span>
            )}
          </button>
          <button
            type="button"
            className="hdr-icon-btn"
            title="Notifications"
            aria-label="Notifications"
            onClick={() => navigate('notifications')}
          >
            <span className={bellWiggling ? 'm-bell-wiggle' : undefined} style={{ display: 'inline-flex' }}>
              <IC n="bell" s={16} />
            </span>
            {unread > 0 && (
              <span key={`notif-${unread}`} className="hdr-badge m-badge-pop">
                {unread}
              </span>
            )}
          </button>
          <button
            type="button"
            className="hdr-avatar"
            title={user?.name ? `${user.name} (View Profile)` : 'Profile'}
            aria-label="Open profile"
            onClick={() => navigate('profile')}
            style={{
              padding: 0,
              overflow: 'hidden',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              border: showAvatarImg ? '2px solid var(--accent, #7C5CFC)' : 'none',
              background: 'var(--void, #0F172A)',
            }}
          >
            {showAvatarImg ? (
              <img
                src={avatarSrc}
                alt={user?.name || 'User'}
                onError={() => setAvatarLoadError(true)}
                style={{
                  width: '100%',
                  height: '100%',
                  borderRadius: '999px',
                  objectFit: 'cover',
                  display: 'block',
                }}
              />
            ) : (
              initials
            )}
          </button>
        </div>
      </header>

      {/* Mobile drawer — sibling of header so it is not clipped */}
      <div
        className={`mobile-nav-backdrop ${mobileOpen ? 'is-open' : ''}`}
        onClick={closeMobile}
        aria-hidden={!mobileOpen}
      />
      <aside
        id="mobile-nav-drawer"
        className={`mobile-nav-drawer ${mobileOpen ? 'is-open' : ''}`}
        aria-hidden={!mobileOpen}
        aria-label="Mobile navigation"
      >
        <div className="mobile-nav-drawer-head">
          <strong>Menu</strong>
          <button type="button" className="nav-mobile-toggle" aria-label="Close menu" onClick={closeMobile}>
            <X size={20} />
          </button>
        </div>
        <div className="mobile-nav-drawer-body">
          <MobileNavSection title="Main" items={nav.main} onNavigate={closeMobile} />
          <MobileNavSection title="Campaign Hub" items={nav.campaign} onNavigate={closeMobile} />
          <MobileNavSection title="Billing & Support" items={nav.billing} onNavigate={closeMobile} />
          <Link href={nav.itSupport.href} className="mobile-nav-link mobile-nav-link-solo" onClick={closeMobile}>
            <IC n="help" s={16} />
            <span>{nav.itSupport.label}</span>
          </Link>
        </div>
      </aside>
    </>
  );
}
