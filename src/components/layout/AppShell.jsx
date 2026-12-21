'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { usePathname } from 'next/navigation';
import { AppHeader } from './AppHeader';
import { PageTransition, PresenceBanner } from '@/components/motion';
import { useApp } from '@/contexts/AppContext';
import {
  EmployeeQuickViewModal,
  Modal,
  IC,
} from '@/components/hrms/HrmsLegacy';
import { GlobalMessengerModal } from '@/components/chat/GlobalMessengerModal';
import { MessengerNotificationToast } from '@/components/chat/MessengerNotificationToast';
import { SuperAdminRequiredActionsModal } from '@/components/admin/SuperAdminRequiredActionsModal';
import {
  ShiftReverseStopwatch,
  getShiftHours,
  parseClockInTime,
  formatTime12,
} from '@/components/attendance/ShiftReverseStopwatch';
import { countMonthlyEarlyLogoutWarnings } from '@/lib/attendance-policy';
import { istIsoDate, istTimeString } from '@/lib/ist-time';
import { getAuthToken, API_BASE } from '@/lib/auth-client';
import { AlertTriangle, Clock, LogOut } from 'lucide-react';

export function AppShell({ children }) {
  const {
    user,
    db,
    save,
    logout,
    showLogoutModal,
    setShowLogoutModal,
    quickViewUser,
    setQuickViewUser,
    showMessengerInbox,
    setShowMessengerInbox,
    chatTargetUser,
    setChatTargetUser,
    chatTargetGroup,
    setChatTargetGroup,
    openChatWithUser,
    openChatWithGroup,
  } = useApp();

  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const pathname = usePathname();
  const [nowTime, setNowTime] = useState(() => new Date());
  const [systemAlert, setSystemAlert] = useState(null);
  const [dismissedAlert, setDismissedAlert] = useState(false);

  // Poll system announcement / stop status
  useEffect(() => {
    let cancel = false;
    const fetchStatus = async () => {
      try {
        const token = getAuthToken();
        const res = await fetch(`${API_BASE}/settings`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (res.ok) {
          const data = await res.json();
          if (!cancel) {
            if (data.hrms_stopped === 'true' || data.hrms_announcement) {
              setSystemAlert({
                stopped: data.hrms_stopped === 'true',
                message: data.hrms_announcement,
                level: data.hrms_announcement_level || (data.hrms_stopped === 'true' ? 'urgent' : 'info'),
                updatedAt: data.hrms_announcement_updated_at,
              });
            } else {
              setSystemAlert(null);
            }
          }
        }
      } catch (e) {}
    };
    fetchStatus();
    const interval = setInterval(fetchStatus, 60000);
    return () => {
      cancel = true;
      clearInterval(interval);
    };
  }, []);

  // Today ISO date in IST (tracks live clock so open tabs never stay pinned to yesterday)
  const todayIso = istIsoDate(nowTime);

  // Today's attendance record for current user
  const todayRec = useMemo(() => {
    if (!user) return null;
    const currentIds = [
      user.id,
      user._id,
      user.employee_id,
      user.eid,
      user.email?.toLowerCase(),
    ].filter(Boolean).map(String);

    return (db?.attendance || []).find((a) => {
      const aUid = a.uid || a.user_id || (typeof a.user_id === 'object' ? a.user_id?._id : null);
      const aEmail = a.email || a.user_id?.email || a.employee_email;
      const aEmpId = a.employee_id || a.user_id?.employee_id;

      const matchUser =
        currentIds.includes(String(aUid)) ||
        (aEmail && currentIds.includes(String(aEmail).toLowerCase())) ||
        (aEmpId && currentIds.includes(String(aEmpId)));

      const matchDate = String(a.date || '').slice(0, 10) === todayIso;
      return matchUser && matchDate;
    });
  }, [db?.attendance, user, todayIso]);

  const isClockedIn = Boolean(
    todayRec &&
    (todayRec.in || todayRec.check_in_time) &&
    todayRec.status !== 'absent' &&
    String(todayRec.source || 'clock') !== 'sheet'
  );
  const isClockedOut = Boolean(todayRec?.out || todayRec?.check_out_time);

  const shiftHours = useMemo(() => getShiftHours(todayRec?.date || todayIso), [todayRec, todayIso]);

  const clockInDt = useMemo(() => {
    if (!isClockedIn) return null;
    return parseClockInTime(todayRec.date || todayIso, todayRec.in || todayRec.check_in_time);
  }, [isClockedIn, todayRec, todayIso]);

  const targetEndDt = useMemo(() => {
    if (!clockInDt) return null;
    return new Date(clockInDt.getTime() + shiftHours * 3600 * 1000);
  }, [clockInDt, shiftHours]);

  // Sync live clock when logout modal opens or across midnight / tab visibility
  useEffect(() => {
    const syncClock = () => setNowTime(new Date());
    if (showLogoutModal) syncClock();
    const intervalMs = showLogoutModal && isClockedIn && !isClockedOut ? 1000 : 60000;
    const interval = setInterval(syncClock, intervalMs);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', syncClock);
    }
    return () => {
      clearInterval(interval);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', syncClock);
      }
    };
  }, [showLogoutModal, isClockedIn, isClockedOut]);

  const remainingSecs = useMemo(() => {
    if (!targetEndDt || isClockedOut) return 0;
    return Math.max(0, Math.floor((targetEndDt.getTime() - nowTime.getTime()) / 1000));
  }, [targetEndDt, isClockedOut, nowTime]);

  const isEarlyShift = isClockedIn && !isClockedOut && remainingSecs > 0;

  // Monthly early logout count
  const curMonth = nowTime.getMonth() + 1;
  const curYear = nowTime.getFullYear();
  const earlyCount = useMemo(() => {
    if (!user) return 0;
    return countMonthlyEarlyLogoutWarnings(
      db?.attendanceWarnings,
      user.id || user._id,
      curMonth,
      curYear
    );
  }, [db?.attendanceWarnings, user, curMonth, curYear]);

  const isPenaltyWarning = earlyCount >= 2;
  const nextWarningNum = earlyCount + 1;

  const remH = Math.floor(remainingSecs / 3600);
  const remM = Math.floor((remainingSecs % 3600) / 60);
  const remS = remainingSecs % 60;
  const remFormatted = `${String(remH).padStart(2, '0')}h ${String(remM).padStart(2, '0')}m ${String(remS).padStart(2, '0')}s`;

  const handleConfirmLogout = async (alsoClockOut = false) => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);

    try {
      const liveTodayIso = istIsoDate(new Date());
      // Only punch attendance check-out when explicitly chosen for today's active shift
      if (alsoClockOut && isClockedIn && !isClockedOut && todayIso === liveTodayIso) {
        const token = getAuthToken();
        const nowStr = istTimeString(new Date());
        if (token) {
          const res = await fetch(`${API_BASE}/attendance/check-out`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              date: liveTodayIso,
              check_out_time: nowStr,
            }),
          });
          if (res.ok) {
            const data = await res.json().catch(() => ({}));
            // Dispatch update so any active views catch the state
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('hrms:attendance-update', {
                  detail: { action: 'clock-out', record: data },
                })
              );
            }
          }
        }
      }
    } catch (err) {
      console.error('Logout checkout sync error:', err);
    } finally {
      setIsLoggingOut(false);
      setShowLogoutModal(false);
      logout();
    }
  };

  return (
    <div className="app-shell">
      <AppHeader />
      <PresenceBanner visible={Boolean(systemAlert && !dismissedAlert)}>
        {systemAlert && (
          <div
            style={{
              background:
                systemAlert.stopped || systemAlert.level === 'urgent'
                  ? 'linear-gradient(90deg, #dc2626 0%, #b91c1c 100%)'
                  : systemAlert.level === 'warning'
                  ? 'linear-gradient(90deg, #d97706 0%, #b45309 100%)'
                  : 'linear-gradient(90deg, #0284c7 0%, #0369a1 100%)',
              color: '#ffffff',
              padding: '10px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              fontSize: 13,
              fontWeight: 600,
              boxShadow: '0 2px 8px rgba(0,0,0,0.15)',
              zIndex: 90,
              position: 'relative',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1 }}>
              <span style={{ fontSize: 16 }}>
                {systemAlert.stopped ? '🚨' : systemAlert.level === 'warning' ? '⚠️' : '📢'}
              </span>
              <span>
                <strong>{systemAlert.stopped ? 'HRMS EMERGENCY PAUSE: ' : 'ANNOUNCEMENT: '}</strong>
                {systemAlert.message || (systemAlert.stopped ? 'HRMS operations are temporarily paused by administration. All attendance records are protected.' : '')}
              </span>
            </div>
            {!systemAlert.stopped && (
              <button
                type="button"
                onClick={() => setDismissedAlert(true)}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  color: '#fff',
                  borderRadius: 4,
                  padding: '3px 8px',
                  cursor: 'pointer',
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                Dismiss
              </button>
            )}
          </div>
        )}
      </PresenceBanner>
      <div className="main-area">
        <div className="page-content">
          <PageTransition routeKey={pathname}>{children}</PageTransition>
        </div>
      </div>

      <Modal
        open={showLogoutModal}
        onClose={() => !isLoggingOut && setShowLogoutModal(false)}
        title={isEarlyShift ? (isPenaltyWarning ? '🚨 Critical: Half-Day Absent Deduction' : '⚠️ Early Logout Warning') : 'Sign out'}
        subtitle={isEarlyShift ? `Incomplete ${shiftHours}-Hour Work Shift` : 'End your CEGS OS session'}
        maxWidth={480}
      >
        {isEarlyShift ? (
          <div>
            <div
              style={{
                background: isPenaltyWarning ? '#fef2f2' : '#fffbeb',
                border: `1px solid ${isPenaltyWarning ? '#fecaca' : '#fde68a'}`,
                borderRadius: 14,
                padding: '16px 18px',
                marginBottom: 16,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    background: isPenaltyWarning ? '#fee2e2' : '#fef3c7',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: isPenaltyWarning ? '#dc2626' : '#d97706',
                    flexShrink: 0,
                  }}
                >
                  <AlertTriangle size={18} />
                </div>
                <span
                  style={{
                    fontWeight: 800,
                    fontSize: 14,
                    color: isPenaltyWarning ? '#dc2626' : '#b45309',
                    letterSpacing: '-0.01em',
                  }}
                >
                  {isPenaltyWarning
                    ? `Warning #${nextWarningNum}: Marks Half-Day Absent`
                    : `Early Departure Warning (${nextWarningNum} of 2)`}
                </span>
              </div>

              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  padding: '12px 16px',
                  borderRadius: 12,
                  marginBottom: 14,
                  boxShadow: '0 1px 2px rgba(0, 0, 0, 0.03)',
                }}
              >
                <div>
                  <div style={{ fontSize: 10.5, color: '#64748b', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.02em' }}>
                    Remaining Shift Time
                  </div>
                  <div style={{ fontSize: 18, fontWeight: 800, color: '#0f172a', fontVariantNumeric: 'tabular-nums', marginTop: 2 }}>
                    {remFormatted}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div style={{ fontSize: 10.5, color: '#64748b', textTransform: 'uppercase', fontWeight: 700, letterSpacing: '0.02em' }}>
                    Shift Cycle ({shiftHours} Hours)
                  </div>
                  <div style={{ fontSize: 12.5, fontWeight: 700, color: '#0284c7', marginTop: 2 }}>
                    In: {formatTime12(clockInDt)} • Out: {formatTime12(targetEndDt)}
                  </div>
                </div>
              </div>

              <div style={{ fontSize: 13, lineHeight: 1.5 }}>
                {isPenaltyWarning ? (
                  <>
                    <p style={{ margin: '0 0 6px 0', color: '#dc2626', fontWeight: 800 }}>
                      ⚠️ You currently have {earlyCount} early logout warning{earlyCount > 1 ? 's' : ''} this month.
                    </p>
                    <p style={{ margin: 0, color: '#7f1d1d' }}>
                      Clocking out before completing your {shiftHours} hours will trigger your <strong>{nextWarningNum}th early departure</strong> and mark you as <strong>Half-Day Absent</strong> with a payroll deduction.
                    </p>
                  </>
                ) : (
                  <>
                    <p style={{ margin: '0 0 6px 0', color: '#b45309', fontWeight: 800 }}>
                      You have not completed your {shiftHours}-hour shift cycle.
                    </p>
                    <p style={{ margin: 0, color: '#78350f' }}>
                      Clocking out early will record an <strong>Early Logout Warning ({nextWarningNum} of 2)</strong>. If you only need to sign out of the browser, choose <strong>Log Out Only</strong> to keep your shift stopwatch running.
                    </p>
                  </>
                )}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setShowLogoutModal(false)}
                disabled={isLoggingOut}
                style={{
                  background: '#f1f5f9',
                  border: '1px solid #cbd5e1',
                  color: '#334155',
                  fontWeight: 700,
                  padding: '9px 14px',
                  borderRadius: 10,
                  cursor: 'pointer',
                  fontSize: 13,
                }}
              >
                Stay Signed In
              </button>
              <button
                type="button"
                onClick={() => handleConfirmLogout(false)}
                disabled={isLoggingOut}
                style={{
                  background: '#0F766E',
                  border: 'none',
                  color: '#ffffff',
                  fontWeight: 700,
                  padding: '9px 14px',
                  borderRadius: 10,
                  cursor: isLoggingOut ? 'not-allowed' : 'pointer',
                  fontSize: 13,
                  boxShadow: '0 4px 12px rgba(15, 118, 110, 0.25)',
                }}
              >
                {isLoggingOut ? 'Logging out…' : 'Log Out Only (Keep Timer Running)'}
              </button>
              <button
                type="button"
                onClick={() => handleConfirmLogout(true)}
                disabled={isLoggingOut}
                style={{
                  background: isPenaltyWarning
                    ? 'linear-gradient(135deg, #dc2626 0%, #b91c1c 100%)'
                    : 'linear-gradient(135deg, #ea580c 0%, #c2410c 100%)',
                  color: '#ffffff',
                  border: 'none',
                  fontWeight: 700,
                  padding: '9px 14px',
                  borderRadius: 10,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: isLoggingOut ? 'not-allowed' : 'pointer',
                  opacity: isLoggingOut ? 0.7 : 1,
                  boxShadow: isPenaltyWarning
                    ? '0 4px 14px rgba(220, 38, 38, 0.35)'
                    : '0 4px 14px rgba(234, 88, 12, 0.35)',
                  fontSize: 13,
                }}
              >
                <LogOut size={14} />
                {isLoggingOut
                  ? 'Logging out…'
                  : isPenaltyWarning
                  ? 'Clock Out & Log Out (Half-Day Penalty)'
                  : 'Clock Out & Log Out'}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <p style={{ color: 'var(--text-secondary)', marginBottom: 20 }}>
              {isClockedIn && !isClockedOut
                ? `Your ${shiftHours}-hour shift is complete. Choose whether to log out of CEGS OS only or also punch Clock Out.`
                : 'Are you sure you want to log out of CEGS OS?'}
            </p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setShowLogoutModal(false)}
                disabled={isLoggingOut}
              >
                Stay signed in
              </button>
              {isClockedIn && !isClockedOut ? (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => handleConfirmLogout(false)}
                    disabled={isLoggingOut}
                  >
                    Log Out Only
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => handleConfirmLogout(true)}
                    disabled={isLoggingOut}
                  >
                    <LogOut size={14} /> {isLoggingOut ? 'Logging out…' : 'Clock Out & Log Out'}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => handleConfirmLogout(false)}
                  disabled={isLoggingOut}
                >
                  <LogOut size={14} /> {isLoggingOut ? 'Logging out…' : 'Log out'}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {quickViewUser && (
        <EmployeeQuickViewModal
          targetUser={quickViewUser}
          currentUser={user}
          db={db}
          onClose={() => setQuickViewUser(null)}
          onStartChat={openChatWithUser}
        />
      )}

      <GlobalMessengerModal
        open={showMessengerInbox}
        onClose={() => {
          setShowMessengerInbox(false);
          setChatTargetUser(null);
          setChatTargetGroup?.(null);
        }}
        currentUser={user}
        targetUser={chatTargetUser}
        setTargetUser={setChatTargetUser}
        targetGroup={chatTargetGroup}
        setTargetGroup={setChatTargetGroup}
        db={db}
        save={save}
      />

      {/* Global Shift Countdown Timer */}
      <ShiftReverseStopwatch
        currentUser={user}
        db={db}
        save={save}
      />

      {/* Floating Real-time Messenger Notification Toast with Audio Chime */}
      <MessengerNotificationToast
        currentUser={user}
        messages={db?.messages || []}
        groups={db?.chatGroups || []}
        isMessengerOpen={showMessengerInbox}
        activeTargetUserId={chatTargetUser?.id}
        activeTargetGroupId={chatTargetGroup?.id}
        onOpenChatWithUser={openChatWithUser}
        onOpenChatWithGroup={openChatWithGroup}
      />

      {String(user?.role || '').toLowerCase() === 'super_admin' && (
        <SuperAdminRequiredActionsModal user={user} />
      )}
    </div>
  );
}
