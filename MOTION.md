# CEGS HRMS — Motion System Specification (`MOTION.md`)

Purely additive motion layer across every portal in CEGS HRMS. Motion never alters API timing, business logic, role guards, design colors, radii, or layout structure.

## 1. Tokens (`src/lib/motion.ts` & `src/styles/motion.css`)

| Token | Value | Purpose |
| :--- | :--- | :--- |
| **Instant** | `100ms` (`0.1s`) | Exit animations, dropdown close, tooltip hide |
| **Fast** | `150ms` (`0.15s`) | Button/row hover, press release, focus rings, chip color transitions |
| **Base** | `200ms` (`0.2s`) | Route/page enter, dialog scale-in, toggle thumb, reveal items |
| **Moderate** | `300ms` (`0.3s`) | Mobile/peek drawer edge slide, inline expand/collapse |
| **Slow** | `450ms` (`0.45s`) | Page-level / single calm attention pulse only |
| **Progress** | `700ms` (`0.7s`) | Progress bars & SVG radial/donut stroke draw-in |
| **Enter Easing** | `cubic-bezier(0.16, 1, 0.3, 1)` | Decelerated entry for UI appearing in view |
| **Exit Easing** | `cubic-bezier(0.7, 0, 0.84, 0)` | Accelerated exit so old UI gets out of the way immediately |
| **Move Easing** | `ease-in-out` | State flips, error shake, color shifts |
| **Spring** | `{ stiffness: 300, damping: 30, mass: 1 }` | Physical elements: sliding pills, badges, toasts, drag settle |
| **Stagger** | `40ms` per sibling (max `8` items) | Initial KPI/card entrance only — disabled on dense tables |
| **Distances** | Translate `4–12px`, scale `0.96–1.02` | Restraint: transform + opacity only (`60fps`) |

## 2. Primitives & Hooks (`src/components/motion/index.jsx`)

- **`MotionRoot`**: Wraps app trees in `<LazyMotion features={domAnimation}>` and `<MotionConfig reducedMotion="user">`.
- **`ReducedMotionOverrideProvider`**: Dev-only context override allowing in-page reduced-motion preview alongside `.m-reduced-motion-preview`.
- **`usePrefersReducedMotion()`**: Reactive media query hook (`prefers-reduced-motion: reduce`), honoring `ReducedMotionOverrideProvider` when active.
- **`useInView(ref, options)`**: Triggers once when an element enters the viewport (`{ threshold = 0.1, once = true }`).
- **`useCountUp(target, opts)` / `<AnimatedNumber />`**: Smoothly counts from `0` to numeric value once on first view (`duration = 450ms`, `tabular-nums`). Preserves exact formatted text (`prefix`, `suffix`, `en-IN` grouping or `useLocale={false}`) via `aria-label={finalText}` while hiding intermediate ticks with `aria-hidden="true"`. Zero animation under reduced motion.
- **`<AnimatedProgressBar />` / `<AnimatedRingCircle />`**: Animates width or `strokeDasharray` from `0` to target over `700ms` (`--m-dur-progress`) on initial view; pulses once if `breached` is true.
- **`<PageTransition />`**: `200ms` fade + `8px` rise on route changes (`routeKey`); never blocks clicks or delays routing.
- **`<Reveal />`**: One-time fade-up reveal (`40ms` stagger capped at `8`). Skipped when reduced motion is preferred or on large tables.
- **`useAsyncButtonState` / `<AsyncButton />`**: Wraps an existing click handler or derives from `loading`/`success`/`error` state: inline spinner while pending, animated check (`~1s`) on success, or `250ms` horizontal shake (`.m-shake`) on failure alongside `.sr-only` `aria-live="polite"` text.
- **`<PresenceDialog />`, `<PresenceDrawer />`, `<PresenceDropdown />`, `<PresenceBanner />`**: `AnimatePresence` backdrop fade + dialog scale-in (`0.96 -> 1`), right-edge drawer slide, trigger-origin dropdown scale/fade, or height collapse banner.
- **`<SlidingTabs />`**: Smooth `layoutId` pill/underline transition across tab items.
- **`<QueuePresenceList />` / `<QueuePresenceItem />`**: `AnimatePresence` + `layout` exit collapse for approval queue items.
- **`<MotionToast />`**: Spring slide-in toast with linear auto-dismiss bar, hover/focus pause, and `drag="x"` swipe-to-dismiss.
- **`<SkeletonBox />`**: Shimmer placeholder (`aria-hidden="true"`) matching content dimensions.

## 3. Usage Rules: Do & Don't

### Do
- Animate `transform` and `opacity` wherever possible; reserve color transitions for existing state tokens (`--accent`, `--green`, `--red`, `--amber`).
- Keep dense tables (`Recruitment`, `All Staff Payroll`, `Revenue Sheets`, `Permissions` 50+ rows) to **hover, focus, press, and save/error feedback only** — no row stagger or entrance choreography.
- Attach `aria-live="polite"` on toast and async status announcements so feedback never depends purely on visuals.
- Verify print outputs (`Payslip Document`, `Reports`, `Revenue PDF`, `Invoice Print`) stay static via `@media print`.

### Don't
- Do **not** wrap synchronous click/submit handlers in `setTimeout` delays before firing real API calls.
- Do **not** add infinite bouncing, glowing, or floating loops (only live status dots and skeleton shimmers loop).
- Do **not** alter `onClick` arguments, `role`/`aria-*` attributes, DOM IDs, form validation logic, or theme colors when adding motion wrappers.
- Do **not** run count-ups on re-renders caused by search/typing/sorting; key `AnimatedNumber` cleanly or animate once on mount/period switch.

## 4. Dev Verification Playground
- Available **exclusively in development** at `/motion-playground` (`src/app/motion-playground/page.jsx`).
- Blocked cleanly with `notFound()` in production (`process.env.NODE_ENV !== 'development'`).
