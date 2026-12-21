'use client';

import Link from 'next/link';
import { AnimatePresence, m } from 'framer-motion';
import { IC } from '@/components/hrms/HrmsLegacy';
import { MOTION_DURATIONS, MOTION_EASE } from '@/lib/motion';

export function NavDropdown({
  label,
  items = [],
  active,
  open,
  onEnter,
  onLeave,
  onToggle,
  onNavigate,
}) {
  return (
    <div className="nav-dropdown-wrapper" onMouseEnter={onEnter} onMouseLeave={onLeave}>
      <button
        type="button"
        className={`nav-capsule-btn ${active || open ? 'active' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          onToggle();
        }}
        aria-expanded={open}
        aria-haspopup="menu"
      >
        <span>{label}</span>
        <IC
          n="chevron"
          s={11}
          style={{
            transition: 'transform var(--m-dur-fast, 150ms) var(--m-ease-enter, cubic-bezier(0.16, 1, 0.3, 1))',
            transform: open ? 'rotate(180deg)' : 'rotate(0deg)',
          }}
        />
      </button>
      <AnimatePresence>
        {open && (
          <m.div
            key="nav-dropdown-panel"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: MOTION_DURATIONS.instant, ease: MOTION_EASE.enter }}
            className="nav-dropdown-menu"
            role="menu"
            onMouseEnter={onEnter}
            onMouseLeave={onLeave}
          >
            {items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="dropdown-item m-link-motion"
                role="menuitem"
                onClick={() => onNavigate?.()}
              >
                <IC n={item.icon} /> {item.label}
              </Link>
            ))}
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}
