'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AnimatePresence,
  LazyMotion,
  MotionConfig,
  domMax,
  m,
} from 'framer-motion';
import {
  MOTION_DISTANCES,
  MOTION_DURATIONS,
  MOTION_EASE,
  MOTION_SPRING,
  backdropVariants,
  bannerVariants,
  dialogVariants,
  drawerRightVariants,
  dropdownVariants,
  pageTransitionVariants,
  queueItemVariants,
  staggerDelay,
  toastVariants,
} from '@/lib/motion';

const ReducedMotionOverrideContext = createContext(null);

export function ReducedMotionOverrideProvider({ reduced = null, children }) {
  return (
    <ReducedMotionOverrideContext.Provider value={reduced}>
      {children}
    </ReducedMotionOverrideContext.Provider>
  );
}

/**
 * Wraps root app shells so every child portal inherits LazyMotion + OS reduced-motion support.
 */
export function MotionRoot({ children }) {
  return (
    <LazyMotion features={domMax}>
      <MotionConfig reducedMotion="user">{children}</MotionConfig>
    </LazyMotion>
  );
}

/**
 * Tracks OS `(prefers-reduced-motion: reduce)` and any dev playground override.
 */
export function usePrefersReducedMotion() {
  const override = useContext(ReducedMotionOverrideContext);
  const [osPrefers, setOsPrefers] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setOsPrefers(mq.matches);
    const onChange = (e) => setOsPrefers(e.matches);
    if (mq.addEventListener) {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  return typeof override === 'boolean' ? override : osPrefers;
}

/**
 * Triggers once when an element enters the viewport.
 */
export function useInView(ref, options = {}) {
  const { threshold = 0.1, once = true } = options;
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const el = ref?.current;
    if (!el) return undefined;
    if (typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return undefined;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
            if (once) obs.disconnect();
            break;
          } else if (!once) {
            setInView(false);
          }
        }
      },
      { threshold }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [ref, threshold, once]);

  return inView;
}

/**
 * Counts up once on initial view while snapping strictly to the real target value.
 * Disabled cleanly under prefers-reduced-motion.
 */
export function useCountUp(targetValue, options = {}) {
  const { duration = 450, enabled = true, decimals = 0 } = options;
  const numericTarget = Number(targetValue);
  const isValidNumber = Number.isFinite(numericTarget);
  const reducedMotion = usePrefersReducedMotion();

  const [displayValue, setDisplayValue] = useState(() =>
    isValidNumber ? numericTarget : 0
  );
  const hasAnimatedInitialRef = useRef(false);
  const prevTargetRef = useRef(numericTarget);
  const [justUpdated, setJustUpdated] = useState(false);

  useEffect(() => {
    if (!isValidNumber) return undefined;

    if (reducedMotion || !enabled) {
      setDisplayValue(numericTarget);
      hasAnimatedInitialRef.current = true;
      prevTargetRef.current = numericTarget;
      return undefined;
    }

    const fromVal = hasAnimatedInitialRef.current ? prevTargetRef.current : 0;
    const isPostLoadUpdate =
      hasAnimatedInitialRef.current && prevTargetRef.current !== numericTarget;
    prevTargetRef.current = numericTarget;

    if (isPostLoadUpdate) {
      setJustUpdated(true);
    }

    if (fromVal === numericTarget) {
      setDisplayValue(numericTarget);
      hasAnimatedInitialRef.current = true;
      return undefined;
    }

    let rafId = 0;
    let startTs = null;
    const factor = Math.pow(10, decimals);

    const step = (ts) => {
      if (startTs === null) startTs = ts;
      const elapsed = ts - startTs;
      const t = Math.min(1, elapsed / duration);
      // Cubic ease-out matching enter deceleration curve
      const eased = 1 - Math.pow(1 - t, 3);
      const current = fromVal + (numericTarget - fromVal) * eased;
      const rounded =
        decimals > 0 ? Math.round(current * factor) / factor : Math.round(current);
      setDisplayValue(rounded);
      if (t < 1) {
        rafId = requestAnimationFrame(step);
      } else {
        setDisplayValue(numericTarget);
        hasAnimatedInitialRef.current = true;
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [numericTarget, isValidNumber, reducedMotion, enabled, duration, decimals]);

  useEffect(() => {
    if (!justUpdated) return undefined;
    const t = setTimeout(() => setJustUpdated(false), 620);
    return () => clearTimeout(t);
  }, [justUpdated]);

  return { value: displayValue, justUpdated };
}

function formatDisplayNum(val, { locale = 'en-IN', decimals = 0, useLocale = true } = {}) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '0';
  if (!useLocale) return decimals > 0 ? n.toFixed(decimals) : String(Math.round(n));
  return n.toLocaleString(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * Tabular numeral count-up display with screen-reader exact final value preservation.
 */
export function AnimatedNumber({
  value,
  prefix = '',
  suffix = '',
  locale = 'en-IN',
  decimals = 0,
  useLocale = true,
  duration = 450,
  className = '',
  style,
}) {
  const ref = useRef(null);
  const inView = useInView(ref, { threshold: 0.05, once: true });
  const target = Number(value) || 0;
  const { value: animatedVal, justUpdated } = useCountUp(target, {
    duration,
    enabled: inView,
    decimals,
  });

  const finalText = `${prefix}${formatDisplayNum(target, { locale, decimals, useLocale })}${suffix}`;
  const liveText = `${prefix}${formatDisplayNum(animatedVal, { locale, decimals, useLocale })}${suffix}`;

  return (
    <span
      ref={ref}
      aria-label={finalText}
      className={`${justUpdated ? 'm-flash-update' : ''} ${className}`.trim()}
      style={{ fontVariantNumeric: 'tabular-nums', ...style }}
    >
      <span aria-hidden="true">{liveText}</span>
    </span>
  );
}

/**
 * Progress bar filling from 0 -> value on first view (700ms). Pulses once if breached.
 */
export function AnimatedProgressBar({
  pct = 0,
  className = 'progress-fill',
  trackClassName = 'progress-track',
  color,
  height,
  breached = false,
  style,
  trackStyle,
}) {
  const ref = useRef(null);
  const inView = useInView(ref, { threshold: 0.1, once: true });
  const reducedMotion = usePrefersReducedMotion();
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const [shownPct, setShownPct] = useState(() => (reducedMotion ? clamped : 0));

  useEffect(() => {
    if (reducedMotion || inView) {
      const raf = requestAnimationFrame(() => setShownPct(clamped));
      return () => cancelAnimationFrame(raf);
    }
    return undefined;
  }, [inView, clamped, reducedMotion]);

  return (
    <div
      ref={ref}
      className={`${trackClassName} ${breached && !reducedMotion ? 'm-pulse-once' : ''}`.trim()}
      style={{ ...(height ? { height } : {}), ...trackStyle }}
      role="progressbar"
      aria-valuenow={Math.round(clamped)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className={className}
        style={{
          width: `${shownPct}%`,
          ...(color ? { background: color } : {}),
          ...style,
        }}
      />
    </div>
  );
}

/**
 * Animated SVG circular ring segment that draws smoothly from 0 on first view.
 */
export function AnimatedRingCircle({
  cx = 70,
  cy = 70,
  r = 54,
  pct = 0,
  offsetPct = 0,
  stroke = 'var(--accent)',
  strokeWidth,
  className = 'donut-ring-fill',
  strokeLinecap = 'round',
  transform,
}) {
  const circleRef = useRef(null);
  const inView = useInView(circleRef, { threshold: 0.1, once: true });
  const reducedMotion = usePrefersReducedMotion();
  const circumference = 2 * Math.PI * r;
  const clampedPct = Math.max(0, Math.min(100, Number(pct) || 0));
  const [activePct, setActivePct] = useState(() => (reducedMotion ? clampedPct : 0));

  useEffect(() => {
    if (reducedMotion || inView) {
      const raf = requestAnimationFrame(() => setActivePct(clampedPct));
      return () => cancelAnimationFrame(raf);
    }
    return undefined;
  }, [inView, clampedPct, reducedMotion]);

  const dashLen = (activePct / 100) * circumference;
  const dashOffset = offsetPct ? -((offsetPct / 100) * circumference) : 0;

  return (
    <circle
      ref={circleRef}
      className={className}
      cx={cx}
      cy={cy}
      r={r}
      fill="none"
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinecap={strokeLinecap}
      strokeDasharray={`${dashLen} ${circumference}`}
      strokeDashoffset={dashOffset}
      transform={transform}
    />
  );
}

/**
 * Route-level enter transition (fade + 8px rise, 200ms). Never blocks clicks or navigation.
 */
export function PageTransition({ routeKey, children, className = '', style }) {
  const reducedMotion = usePrefersReducedMotion();
  if (reducedMotion) {
    return (
      <div className={className} style={style}>
        {children}
      </div>
    );
  }
  return (
    <m.div
      key={routeKey}
      initial="initial"
      animate="animate"
      variants={pageTransitionVariants}
      className={className}
      style={style}
    >
      {children}
    </m.div>
  );
}

/**
 * One-time fade-up reveal (40ms stagger capped at 8 siblings). Never animate 50-row tables with this.
 */
export function Reveal({ index = 0, children, className = '', style }) {
  const reducedMotion = usePrefersReducedMotion();
  if (reducedMotion) {
    return (
      <div className={className} style={style}>
        {children}
      </div>
    );
  }
  return (
    <m.div
      initial={{ opacity: 0, y: MOTION_DISTANCES.md }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: MOTION_DURATIONS.base,
        ease: MOTION_EASE.enter,
        delay: staggerDelay(index),
      }}
      className={className}
      style={style}
    >
      {children}
    </m.div>
  );
}

/**
 * Hook wrapping an existing async action to derive pending -> success check (~1s) -> error shake
 * without modifying original promise timing, errors, or return value.
 */
export function useAsyncButtonState(externalPending) {
  const [internalPending, setInternalPending] = useState(false);
  const [phase, setPhase] = useState('idle'); // 'idle' | 'success' | 'error'
  const prevExternalRef = useRef(Boolean(externalPending));
  const timerRef = useRef(null);

  const scheduleReset = useCallback((ms) => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setPhase('idle'), ms);
  }, []);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
  }, []);

  // Derive completion transition if controlled externally via a boolean loading prop
  useEffect(() => {
    if (typeof externalPending !== 'boolean') return;
    if (prevExternalRef.current && !externalPending) {
      setPhase('success');
      scheduleReset(1000);
    }
    prevExternalRef.current = externalPending;
  }, [externalPending, scheduleReset]);

  const wrap = useCallback(
    (handler) => async (...args) => {
      if (typeof handler !== 'function') return undefined;
      try {
        const result = handler(...args);
        if (result && typeof result.then === 'function') {
          setInternalPending(true);
          try {
            const resolved = await result;
            if (resolved && typeof resolved === 'object' && resolved.ok === false) {
              setPhase('error');
              scheduleReset(500);
            } else {
              setPhase('success');
              scheduleReset(1000);
            }
            return resolved;
          } catch (err) {
            setPhase('error');
            scheduleReset(500);
            throw err;
          } finally {
            setInternalPending(false);
          }
        }
        return result;
      } catch (err) {
        setPhase('error');
        scheduleReset(500);
        throw err;
      }
    },
    [scheduleReset]
  );

  const triggerError = useCallback(() => {
    setPhase('error');
    scheduleReset(500);
  }, [scheduleReset]);

  const triggerSuccess = useCallback(() => {
    setPhase('success');
    scheduleReset(1000);
  }, [scheduleReset]);

  const pending = typeof externalPending === 'boolean' ? externalPending || internalPending : internalPending;

  return { pending, phase, wrap, triggerError, triggerSuccess };
}

/**
 * Button with additive inline spinner, success check morph, and error shake.
 * Never alters disabled rules or delays real click handlers.
 */
export function AsyncButton({
  onClick,
  loading = false,
  success: controlledSuccess,
  error: controlledError,
  variant = 'dark',
  className = '',
  disabled = false,
  type = 'button',
  pendingText,
  successText,
  children,
  style,
  ...rest
}) {
  const { pending, phase, wrap } = useAsyncButtonState(
    typeof loading === 'boolean' ? loading : undefined
  );
  const reducedMotion = usePrefersReducedMotion();

  const isSuccess = typeof controlledSuccess === 'boolean' ? controlledSuccess : phase === 'success';
  const isError = typeof controlledError === 'boolean' ? controlledError : phase === 'error';
  const isBusy = Boolean(pending || loading);

  const handleClick = useMemo(() => (onClick ? wrap(onClick) : undefined), [onClick, wrap]);

  return (
    <button
      type={type}
      disabled={disabled || isBusy}
      onClick={handleClick}
      className={`btn ${variant ? `btn-${variant}` : ''} ${isError && !reducedMotion ? 'm-shake' : ''} ${className}`.trim()}
      style={{ position: 'relative', ...style }}
      {...rest}
    >
      {isBusy ? (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
          <span
            aria-hidden="true"
            className={!reducedMotion ? 'm-icon-spin' : ''}
            style={{
              width: 13,
              height: 13,
              borderRadius: '50%',
              border: '2px solid currentColor',
              borderTopColor: 'transparent',
              display: 'inline-block',
              flexShrink: 0,
            }}
          />
          <span>{pendingText || children}</span>
        </span>
      ) : isSuccess ? (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <svg
            aria-hidden="true"
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            style={{ flexShrink: 0 }}
          >
            <path
              d="M3.5 8.5L6.5 11.5L12.5 4.5"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={!reducedMotion ? 'm-check-stroke' : ''}
            />
          </svg>
          <span>{successText || children}</span>
        </span>
      ) : (
        children
      )}
      <span className="sr-only" aria-live="polite">
        {isBusy ? 'Processing' : isSuccess ? 'Completed' : isError ? 'Action failed' : ''}
      </span>
    </button>
  );
}

/**
 * Dialog wrapper with AnimatePresence backdrop + scale-in exit.
 */
export function PresenceDialog({
  open,
  onClose,
  children,
  backdropStyle,
  backdropClassName = '',
  panelStyle,
  panelClassName = '',
  ariaLabel,
}) {
  return (
    <AnimatePresence>
      {open && (
        <m.div
          key="dialog-backdrop"
          variants={backdropVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          className={backdropClassName}
          style={backdropStyle}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose?.();
          }}
          role="dialog"
          aria-modal="true"
          aria-label={ariaLabel}
        >
          <m.div
            key="dialog-panel"
            variants={dialogVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            className={panelClassName}
            style={panelStyle}
            onClick={(e) => e.stopPropagation()}
          >
            {children}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Edge drawer presence wrapper (slide from right on mobile menu or quick peek).
 */
export function PresenceDrawer({ open, onClose, children, style, className = '', backdropStyle, ariaLabel }) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <m.div
            key="drawer-backdrop"
            variants={backdropVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            style={backdropStyle}
            onClick={onClose}
            aria-hidden="true"
          />
          <m.aside
            key="drawer-panel"
            variants={drawerRightVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            className={className}
            style={style}
            aria-label={ariaLabel}
          >
            {children}
          </m.aside>
        </>
      )}
    </AnimatePresence>
  );
}

/**
 * Dropdown menu scale & fade from trigger origin.
 */
export function PresenceDropdown({ open, children, className = '', style, role = 'menu', onMouseEnter, onMouseLeave }) {
  return (
    <AnimatePresence>
      {open && (
        <m.div
          variants={dropdownVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          className={className}
          style={style}
          role={role}
          onMouseEnter={onMouseEnter}
          onMouseLeave={onMouseLeave}
        >
          {children}
        </m.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Sliding tab bar using Framer Motion layoutId pill/underline transition.
 */
export function SlidingTabs({
  items = [],
  activeKey,
  onChange,
  layoutId = 'sliding-tab-indicator',
  className = 'tabs-bar',
  buttonClassName = 'tab-btn',
  variant = 'underline', // 'underline' | 'pill'
  pillStyle,
  style,
}) {
  return (
    <div className={className} style={style} role="tablist">
      {items.map((item) => {
        const isActive = item.key === activeKey;
        return (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange?.(item.key)}
            className={`${buttonClassName} ${isActive ? 'active' : ''}`.trim()}
            style={{ position: 'relative' }}
          >
            {isActive && (
              <m.span
                layoutId={layoutId}
                transition={MOTION_SPRING}
                aria-hidden="true"
                style={
                  variant === 'pill'
                    ? {
                        position: 'absolute',
                        inset: 0,
                        borderRadius: 'inherit',
                        zIndex: 0,
                        ...(pillStyle || {}),
                      }
                    : {
                        position: 'absolute',
                        left: 6,
                        right: 6,
                        bottom: -1,
                        height: 2,
                        borderRadius: 99,
                        background: 'var(--amber, #D97706)',
                        ...pillStyle,
                      }
                }
              />
            )}
            <span style={{ position: 'relative', zIndex: 1 }}>{item.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Approval queue item wrapper that cleanly animates collapse/exit when decided.
 */
export function QueuePresenceList({ children, className = '', style }) {
  return (
    <div className={className} style={style}>
      <AnimatePresence initial={false}>{children}</AnimatePresence>
    </div>
  );
}

export function QueuePresenceItem({ itemKey, children, className = '', style }) {
  return (
    <m.div
      key={itemKey}
      layout
      variants={queueItemVariants}
      initial="initial"
      animate="animate"
      exit="exit"
      className={className}
      style={style}
    >
      {children}
    </m.div>
  );
}

/**
 * Banner alert wrapper (slides down on mount, collapses on dismiss).
 */
export function PresenceBanner({ visible, show, children, className = '', style }) {
  const isVisible = typeof visible === 'boolean' ? visible : Boolean(show);
  return (
    <AnimatePresence initial={false}>
      {isVisible && (
        <m.div
          variants={bannerVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          className={className}
          style={style}
        >
          {children}
        </m.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Spring toast with auto-dismiss progress bar, hover pause, and drag/swipe-to-dismiss.
 */
export function MotionToast({
  message,
  tone, // 'info' | 'success' | 'error' | 'warning'
  type, // alias for tone
  show,
  duration = 3500,
  onDismiss,
  action,
  style,
}) {
  const reducedMotion = usePrefersReducedMotion();
  const [paused, setPaused] = useState(false);

  const resolvedTone = tone || type || 'info';
  const bg =
    resolvedTone === 'error'
      ? 'var(--red, #DC2626)'
      : resolvedTone === 'success'
        ? 'var(--green, #059669)'
        : resolvedTone === 'warning'
          ? 'var(--amber, #D97706)'
          : 'var(--void, #0F172A)';

  const isShown = (typeof show === 'boolean' ? show : true) && Boolean(message);

  useEffect(() => {
    if (!isShown || !duration || paused) return undefined;
    const timer = setTimeout(() => onDismiss?.(), duration);
    return () => clearTimeout(timer);
  }, [isShown, message, duration, paused, onDismiss]);

  return (
    <AnimatePresence>
      {isShown && (
        <m.div
          role="status"
          aria-live="polite"
          variants={toastVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          drag={reducedMotion ? false : 'x'}
          dragConstraints={{ left: 0, right: 200 }}
          dragElastic={0.25}
          onDragEnd={(_, info) => {
            if (info.offset.x > 70 || info.velocity.x > 300) {
              onDismiss?.();
            }
          }}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
          className="m-toast-stack"
          style={{
            position: 'fixed',
            bottom: 24,
            right: 24,
            zIndex: 10000,
            background: bg,
            color: '#FFFFFF',
            padding: '12px 16px 14px',
            borderRadius: 12,
            boxShadow: 'var(--shadow-lg)',
            fontSize: 13,
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            maxWidth: 'min(420px, calc(100vw - 32px))',
            overflow: 'hidden',
            cursor: reducedMotion ? 'default' : 'grab',
            ...style,
          }}
        >
          <span style={{ flex: 1 }}>{message}</span>
          {action}
          {onDismiss && (
            <button
              type="button"
              onClick={onDismiss}
              aria-label="Dismiss notification"
              style={{
                background: 'rgba(255,255,255,0.16)',
                border: 'none',
                color: '#FFFFFF',
                borderRadius: 6,
                width: 22,
                height: 22,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 13,
                flexShrink: 0,
              }}
            >
              ×
            </button>
          )}
          {!reducedMotion && duration > 0 && !paused && (
            <m.span
              key={`bar-${String(message)}`}
              aria-hidden="true"
              initial={{ scaleX: 1 }}
              animate={{ scaleX: 0 }}
              transition={{ duration: duration / 1000, ease: 'linear' }}
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                height: 3,
                transformOrigin: 'left center',
                background: 'rgba(255,255,255,0.45)',
              }}
            />
          )}
        </m.div>
      )}
    </AnimatePresence>
  );
}

/**
 * Reusable accessible skeleton placeholder matching content dimensions.
 */
export function SkeletonBox({ width = '100%', height = 16, radius = 8, className = '', style }) {
  return (
    <div
      aria-hidden="true"
      className={`shimmer ${className}`.trim()}
      style={{ width, height, borderRadius: radius, ...style }}
    />
  );
}
