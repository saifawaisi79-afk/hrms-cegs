'use client';

import React, { useState } from 'react';
import {
  AnimatedNumber,
  AnimatedProgressBar,
  AnimatedRingCircle,
  AsyncButton,
  MotionToast,
  PresenceBanner,
  PresenceDialog,
  PresenceDrawer,
  QueuePresenceItem,
  QueuePresenceList,
  ReducedMotionOverrideProvider,
  Reveal,
  SkeletonBox,
  SlidingTabs,
} from '@/components/motion';
import { MOTION_DISTANCES, MOTION_DURATIONS, MOTION_EASE, MOTION_SPRING } from '@/lib/motion';

const INITIAL_QUEUE = [
  { id: 'req-1', name: 'Heena Begum', type: 'Casual Leave (2d)', status: 'Pending' },
  { id: 'req-2', name: 'Ashwin P', type: 'WFH Permission', status: 'Pending' },
  { id: 'req-3', name: 'Madiha Mehak', type: 'Early Logout', status: 'Pending' },
];

export default function MotionPlaygroundClient() {
  const [reducedPreview, setReducedPreview] = useState(false);
  const [replayKey, setReplayKey] = useState(0);

  // Counters & progress
  const [kpiValue, setKpiValue] = useState(142500);
  const [progressPct, setProgressPct] = useState(68);
  const [breached, setBreached] = useState(false);

  // Tabs
  const [tabUnderline, setTabUnderline] = useState('overview');
  const [tabPill, setTabPill] = useState('all');

  // Queue
  const [queue, setQueue] = useState(INITIAL_QUEUE);

  // Form states
  const [toggleOn, setToggleOn] = useState(true);
  const [inputInvalid, setInputInvalid] = useState(false);
  const [shakeCount, setShakeCount] = useState(0);

  // Overlays & banners
  const [dialogOpen, setDialogOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [bannerOpen, setBannerOpen] = useState(true);
  const [toastState, setToastState] = useState({ show: false, message: '', type: 'success' });

  const simulateSuccess = () =>
    new Promise((resolve) => setTimeout(() => resolve({ ok: true }), 900));

  const simulateFailure = () =>
    new Promise((resolve) => setTimeout(() => resolve({ ok: false }), 750));

  const handleQueueDecision = (id) => {
    setQueue((prev) => prev.filter((item) => item.id !== id));
  };

  return (
    <ReducedMotionOverrideProvider reduced={reducedPreview ? true : null}>
      <div
        key={replayKey}
        className={reducedPreview ? 'm-reduced-motion-preview' : ''}
        style={{
          minHeight: '100vh',
          padding: '28px 24px 80px',
          maxWidth: 1200,
          margin: '0 auto',
          background: 'var(--bg-body, #F8FAFC)',
          color: 'var(--text-primary, #0F172A)',
        }}
      >
        {/* TOP HEADER */}
        <div
          className="card"
          style={{
            padding: 20,
            marginBottom: 24,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 14,
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h1 style={{ fontSize: 22, fontWeight: 900, margin: 0 }}>
                CEGS HRMS Motion Playground
              </h1>
              <span className="badge b-info">Dev Only</span>
            </div>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '4px 0 0' }}>
              Isolated tuning & verification bench for shared motion primitives, reduced-motion compliance, and print suppression.
            </p>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <label className="ui-toggle" style={{ fontSize: 13, fontWeight: 700 }}>
              <input
                type="checkbox"
                checked={reducedPreview}
                onChange={(e) => setReducedPreview(e.target.checked)}
              />
              <span className="ui-toggle-track" aria-hidden="true" />
              <span>Reduced Motion ({reducedPreview ? 'ON' : 'OFF'})</span>
            </label>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setReplayKey((k) => k + 1)}
            >
              Replay Mount Animations
            </button>
          </div>
        </div>

        {/* TOKENS GRID */}
        <section className="card" style={{ padding: 20, marginBottom: 20 }}>
          <h2 style={{ fontSize: 16, fontWeight: 800, margin: '0 0 12px' }}>
            1. Motion Tokens (src/lib/motion.ts + src/styles/motion.css)
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, fontSize: 12.5 }}>
            <div style={{ padding: 12, borderRadius: 10, background: 'var(--bg-body, #F8FAFC)', border: '1px solid var(--border, #E2E8F0)' }}>
              <strong>Durations (s)</strong>
              <div style={{ marginTop: 6, fontFamily: 'monospace' }}>
                {Object.entries(MOTION_DURATIONS).map(([k, v]) => (
                  <div key={k}>{k}: {Math.round(v * 1000)}ms</div>
                ))}
              </div>
            </div>
            <div style={{ padding: 12, borderRadius: 10, background: 'var(--bg-body, #F8FAFC)', border: '1px solid var(--border, #E2E8F0)' }}>
              <strong>Easings &amp; Spring</strong>
              <div style={{ marginTop: 6, fontFamily: 'monospace' }}>
                <div>enter: {MOTION_EASE.enter.join(', ')}</div>
                <div>exit: {MOTION_EASE.exit.join(', ')}</div>
                <div>spring: k={MOTION_SPRING.stiffness}, d={MOTION_SPRING.damping}</div>
                <div>dist: sm={MOTION_DISTANCES.sm}px md={MOTION_DISTANCES.md}px</div>
              </div>
            </div>
          </div>
        </section>

        {/* BUTTONS & ASYNC PATTERNS */}
        <section className="card" style={{ padding: 20, marginBottom: 20 }}>
          <h2 style={{ fontSize: 16, fontWeight: 800, margin: '0 0 12px' }}>
            2. Buttons &amp; Async Patterns
          </h2>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
            <AsyncButton
              variant="dark"
              onClick={simulateSuccess}
              pendingText="Saving..."
              successText="Saved"
            >
              Async Save (Success Check)
            </AsyncButton>
            <AsyncButton
              variant="outline"
              onClick={simulateFailure}
              pendingText="Submitting..."
            >
              Async Reject (Shake)
            </AsyncButton>
            <button type="button" className="btn btn-amber" onClick={() => setToastState({ show: true, message: 'Action completed smoothly', type: 'success' })}>
              Standard Button Press
            </button>
            <button type="button" className="btn btn-outline" disabled>
              Disabled Button
            </button>
            <span className="m-tooltip-wrap">
              <button type="button" className="btn btn-ghost">
                Hover / Focus for Tooltip
              </button>
              <span className="m-tooltip-bubble">300ms delay · 100ms close</span>
            </span>
          </div>
        </section>

        {/* COUNTERS, PROGRESS & LIVE STATUS */}
        <section className="card" style={{ padding: 20, marginBottom: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            <h2 style={{ fontSize: 16, fontWeight: 800, margin: 0 }}>
              3. Numbers, Progress Bars, Rings &amp; Live Status
            </h2>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => setKpiValue((v) => v + 12500)}
              >
                + ₹12,500 Roll
              </button>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => {
                  const next = progressPct >= 90 ? 35 : progressPct + 25;
                  setProgressPct(next);
                  setBreached(next < 40);
                }}
              >
                Step Progress ({progressPct}%)
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 16, alignItems: 'center' }}>
            <div style={{ padding: 14, borderRadius: 12, border: '1px solid var(--border, #E2E8F0)' }}>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="m-live-dot" style={{ width: 8, height: 8, borderRadius: '50%', background: '#10B981', display: 'inline-block' }} />
                MONTHLY REVENUE TOTAL
              </div>
              <div style={{ fontSize: 28, fontWeight: 900, marginTop: 4 }}>
                <AnimatedNumber value={kpiValue} prefix="₹" />
              </div>
            </div>

            <div style={{ padding: 14, borderRadius: 12, border: '1px solid var(--border, #E2E8F0)' }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>
                Pace Progress ({progressPct}%){breached ? ' — Breached Pulse' : ''}
              </div>
              <AnimatedProgressBar
                pct={progressPct}
                breached={breached}
                color={breached ? '#DC2626' : '#0E7490'}
                height={10}
              />
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <svg width="88" height="88" viewBox="0 0 140 140">
                <circle className="donut-ring-track" cx="70" cy="70" r="54" />
                <AnimatedRingCircle cx={70} cy={70} r={54} pct={progressPct} stroke="var(--accent, #0E7490)" />
              </svg>
              <div style={{ fontSize: 13, fontWeight: 700 }}>
                <AnimatedNumber value={progressPct} suffix="%" useLocale={false} /> Ring Draw
              </div>
            </div>
          </div>
        </section>

        {/* TABS & STAGGERED REVEAL */}
        <section className="card" style={{ padding: 20, marginBottom: 20 }}>
          <h2 style={{ fontSize: 16, fontWeight: 800, margin: '0 0 12px' }}>
            4. Sliding Tabs &amp; Initial Reveal (max 8 siblings)
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <SlidingTabs
              items={[
                { key: 'overview', label: 'Overview' },
                { key: 'team', label: 'Team Targets' },
                { key: 'reports', label: 'Reports' },
              ]}
              activeKey={tabUnderline}
              onChange={setTabUnderline}
              layoutId="playground-underline"
              variant="underline"
            />
            <SlidingTabs
              items={[
                { key: 'all', label: 'All Items' },
                { key: 'pending', label: 'Pending' },
                { key: 'approved', label: 'Approved' },
              ]}
              activeKey={tabPill}
              onChange={setTabPill}
              layoutId="playground-pill"
              variant="pill"
              pillStyle={{ background: 'var(--bg-raised, #E2E8F0)' }}
            />
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
              {[0, 1, 2, 3].map((idx) => (
                <Reveal key={`${replayKey}-${idx}`} index={idx}>
                  <div
                    data-interactive="true"
                    className="card"
                    style={{ padding: 14, borderRadius: 12, cursor: 'pointer' }}
                  >
                    <div style={{ fontWeight: 800, fontSize: 13 }}>Reveal Card #{idx + 1}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 4 }}>
                      Hover for 2px lift
                    </div>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* APPROVAL QUEUE, VALIDATION, SKELETON & OVERLAYS */}
        <section className="card" style={{ padding: 20, marginBottom: 20 }}>
          <h2 style={{ fontSize: 16, fontWeight: 800, margin: '0 0 12px' }}>
            5. Queue Collapse, Form Feedback, Skeleton &amp; Overlays
          </h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 18 }}>
            {/* Queue list */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <strong style={{ fontSize: 13 }}>Approval Queue ({queue.length})</strong>
                <button
                  type="button"
                  className="btn btn-xs btn-ghost"
                  onClick={() => setQueue(INITIAL_QUEUE)}
                >
                  Reset Queue
                </button>
              </div>
              <QueuePresenceList style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {queue.map((item) => (
                  <QueuePresenceItem
                    key={item.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: 'var(--bg-body, #F8FAFC)',
                      border: '1px solid var(--border, #E2E8F0)',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{item.name}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{item.type}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="btn btn-xs btn-green" onClick={() => handleQueueDecision(item.id)}>
                        Approve
                      </button>
                      <button type="button" className="btn btn-xs btn-red" onClick={() => handleQueueDecision(item.id)}>
                        Reject
                      </button>
                    </div>
                  </QueuePresenceItem>
                ))}
              </QueuePresenceList>
            </div>

            {/* Form + Overlays */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input
                  key={shakeCount}
                  type="text"
                  aria-invalid={inputInvalid}
                  className={`form-input ${inputInvalid ? 'm-input-error' : ''}`}
                  defaultValue="Validation focus & error shake"
                  style={{ flex: 1 }}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => {
                    setInputInvalid(true);
                    setShakeCount((c) => c + 1);
                  }}
                >
                  Trigger Shake
                </button>
              </div>

              <label className="ui-toggle" style={{ fontSize: 13, fontWeight: 700 }}>
                <input
                  type="checkbox"
                  checked={toggleOn}
                  onChange={(e) => setToggleOn(e.target.checked)}
                />
                <span className="ui-toggle-track" aria-hidden="true" />
                <span>Spring Switch ({toggleOn ? 'Active' : 'Inactive'})</span>
              </label>

              <SkeletonBox height={22} radius={8} />

              <PresenceBanner show={bannerOpen}>
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: '#DBEAFE',
                    color: '#1E40AF',
                    fontSize: 12.5,
                    fontWeight: 700,
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                  }}
                >
                  <span>PresenceBanner slide &amp; collapse</span>
                  <button type="button" className="btn btn-xs btn-ghost" onClick={() => setBannerOpen(false)}>
                    Dismiss
                  </button>
                </div>
              </PresenceBanner>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-sm btn-dark" onClick={() => setDialogOpen(true)}>
                  Open Dialog
                </button>
                <button type="button" className="btn btn-sm btn-outline" onClick={() => setDrawerOpen(true)}>
                  Open Drawer
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => setToastState({ show: true, message: 'Swipe right or hover to pause', type: 'error' })}
                >
                  Show Error Toast
                </button>
                {!bannerOpen && (
                  <button type="button" className="btn btn-xs btn-ghost" onClick={() => setBannerOpen(true)}>
                    Show Banner
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* DIALOG */}
        <PresenceDialog
          open={dialogOpen}
          onClose={() => setDialogOpen(false)}
          ariaLabel="Motion Playground Dialog"
          backdropStyle={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            zIndex: 9999,
          }}
          panelStyle={{
            background: '#FFFFFF',
            borderRadius: 16,
            padding: 24,
            maxWidth: 420,
            width: '100%',
            boxShadow: 'var(--shadow-xl)',
          }}
        >
          <h3 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 800 }}>PresenceDialog</h3>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '0 0 16px' }}>
            Scale-in 200ms enter curve with faster 150ms exit and backdrop fade.
          </p>
          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-dark" onClick={() => setDialogOpen(false)}>
              Close Dialog
            </button>
          </div>
        </PresenceDialog>

        {/* DRAWER */}
        <PresenceDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          ariaLabel="Motion Playground Drawer"
          backdropStyle={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.45)',
            zIndex: 9998,
          }}
          style={{
            position: 'fixed',
            top: 0,
            right: 0,
            bottom: 0,
            width: 'min(360px, 90vw)',
            background: '#FFFFFF',
            padding: 24,
            zIndex: 9999,
            boxShadow: 'var(--shadow-xl)',
          }}
        >
          <h3 style={{ margin: '0 0 8px', fontSize: 18, fontWeight: 800 }}>PresenceDrawer</h3>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: '0 0 16px' }}>
            Slides cleanly from the viewport edge using enter/exit easing tokens.
          </p>
          <button type="button" className="btn btn-dark" onClick={() => setDrawerOpen(false)}>
            Close Drawer
          </button>
        </PresenceDrawer>

        {/* TOAST */}
        <MotionToast
          show={toastState.show}
          message={toastState.message}
          type={toastState.type}
          onDismiss={() => setToastState((s) => ({ ...s, show: false }))}
          duration={4000}
        />
      </div>
    </ReducedMotionOverrideProvider>
  );
}
