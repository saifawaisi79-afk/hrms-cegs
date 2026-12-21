/**
 * CEGS HRMS — Unified Motion Tokens & Framer Motion Variant Presets
 * Purely additive motion layer: animates transform and opacity only.
 */

export const MOTION_DURATIONS = {
  instant: 0.1,  // 100ms
  fast: 0.15,    // 150ms
  base: 0.2,     // 200ms
  moderate: 0.3, // 300ms
  slow: 0.45,    // 450ms (page-level / full progress emphasis)
  progress: 0.7, // 600-800ms progress bar & SVG ring draws
} as const;

export const MOTION_EASE = {
  enter: [0.16, 1, 0.3, 1] as const,
  exit: [0.7, 0, 0.84, 0] as const,
  move: 'easeInOut' as const,
};

export const MOTION_SPRING = {
  type: 'spring' as const,
  stiffness: 300,
  damping: 30,
  mass: 1,
};

export const MOTION_STAGGER = {
  interval: 0.04, // 40ms (within 30-50ms spec)
  maxItems: 8,
} as const;

export const MOTION_DISTANCES = {
  sm: 4,
  md: 8,
  lg: 12,
  pressScale: 0.97,
  hoverScale: 1.02,
  modalScale: 0.96,
} as const;

/**
 * Standard route/page entry transition (fade + 8px rise, 200ms enter, 100ms exit).
 */
export const pageTransitionVariants = {
  initial: { opacity: 0, y: MOTION_DISTANCES.md },
  animate: {
    opacity: 1,
    y: 0,
    transition: {
      duration: MOTION_DURATIONS.base,
      ease: MOTION_EASE.enter,
    },
  },
  exit: {
    opacity: 0,
    y: -MOTION_DISTANCES.sm,
    transition: {
      duration: MOTION_DURATIONS.instant,
      ease: MOTION_EASE.exit,
    },
  },
};

/**
 * Dialog / Modal overlay backdrop + content scale-in (0.96 -> 1)
 */
export const backdropVariants = {
  initial: { opacity: 0 },
  animate: {
    opacity: 1,
    transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASE.enter },
  },
  exit: {
    opacity: 0,
    transition: { duration: MOTION_DURATIONS.instant, ease: MOTION_EASE.exit },
  },
};

export const dialogVariants = {
  initial: { opacity: 0, scale: MOTION_DISTANCES.modalScale, y: MOTION_DISTANCES.md },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { duration: MOTION_DURATIONS.base, ease: MOTION_EASE.enter },
  },
  exit: {
    opacity: 0,
    scale: MOTION_DISTANCES.modalScale,
    y: MOTION_DISTANCES.sm,
    transition: { duration: MOTION_DURATIONS.instant, ease: MOTION_EASE.exit },
  },
};

/**
 * Edge drawer slide (mobile menu, profile peek drawer)
 */
export const drawerRightVariants = {
  initial: { x: '100%', opacity: 0.6 },
  animate: {
    x: 0,
    opacity: 1,
    transition: { duration: MOTION_DURATIONS.moderate, ease: MOTION_EASE.enter },
  },
  exit: {
    x: '100%',
    opacity: 0,
    transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASE.exit },
  },
};

/**
 * Dropdown menu scaling & fading from trigger origin
 */
export const dropdownVariants = {
  initial: { opacity: 0, scale: 0.96, y: -4 },
  animate: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASE.enter },
  },
  exit: {
    opacity: 0,
    scale: 0.96,
    y: -4,
    transition: { duration: MOTION_DURATIONS.instant, ease: MOTION_EASE.exit },
  },
};

/**
 * Toast slide-in with spring + exit
 */
export const toastVariants = {
  initial: { opacity: 0, y: 12, scale: 0.96 },
  animate: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: MOTION_SPRING,
  },
  exit: {
    opacity: 0,
    x: 12,
    scale: 0.96,
    transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASE.exit },
  },
};

/**
 * Queue / approval card collapse on Approve / Reject / Dismiss
 */
export const queueItemVariants = {
  initial: { opacity: 0, y: MOTION_DISTANCES.md },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: MOTION_DURATIONS.base, ease: MOTION_EASE.enter },
  },
  exit: {
    opacity: 0,
    scale: 0.97,
    y: -4,
    transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASE.exit },
  },
};

/**
 * Alert / System banner collapse
 */
export const bannerVariants = {
  initial: { opacity: 0, y: -8 },
  animate: {
    opacity: 1,
    y: 0,
    transition: { duration: MOTION_DURATIONS.base, ease: MOTION_EASE.enter },
  },
  exit: {
    opacity: 0,
    y: -8,
    transition: { duration: MOTION_DURATIONS.fast, ease: MOTION_EASE.exit },
  },
};

/**
 * Staggered initial reveal container & item (capped at 8 items)
 */
export function staggerDelay(index: number): number {
  if (index <= 0) return 0;
  const clamped = Math.min(index, MOTION_STAGGER.maxItems);
  return clamped * MOTION_STAGGER.interval;
}
