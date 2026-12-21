'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, m } from 'framer-motion';
import { QueuePresenceItem, QueuePresenceList } from '@/components/motion';
import { backdropVariants, dialogVariants } from '@/lib/motion';
import {
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  TrendingDown,
  UserX,
  X,
} from 'lucide-react';
import { getAuthToken, API_BASE } from '@/lib/auth-client';
import { formatDateDMY } from '@/lib/date-format';
import { istIsoDate } from '@/lib/ist-time';

export function SuperAdminRequiredActionsModal({ user }) {
  const router = useRouter();
  const isSuperAdmin = String(user?.role || '').toLowerCase() === 'super_admin';

  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null);
  const [activeTab, setActiveTab] = useState('all'); // 'all' | 'leaves' | 'attendance' | 'joiners' | 'other'
  const [busyKey, setBusyKey] = useState('');
  const [toast, setToast] = useState('');

  const showNotice = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  const broadcastCount = useCallback((counts) => {
    if (typeof window === 'undefined') return;
    window.dispatchEvent(
      new CustomEvent('hrms:required-actions-count', { detail: counts || { total: 0 } })
    );
  }, []);

  const fetchActions = useCallback(
    async ({ autoOpenIfPending = false } = {}) => {
      if (!isSuperAdmin) return;
      const token = getAuthToken();
      if (!token) return;
      setLoading(true);
      try {
        const res = await fetch(`${API_BASE}/admin/required-actions`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const json = await res.json();
        setData(json);
        broadcastCount(json?.counts);

        if (autoOpenIfPending && (json?.counts?.total || 0) > 0 && typeof window !== 'undefined') {
          const todayIso = json?.date || istIsoDate();
          const seenKey = `cegs_sa_req_actions_seen_${user?.id || 'sa'}_${todayIso}`;
          try {
            if (!sessionStorage.getItem(seenKey)) {
              sessionStorage.setItem(seenKey, '1');
              setOpen(true);
            }
          } catch {
            setOpen(true);
          }
        }
      } catch (e) {
        console.warn('Required actions fetch warning:', e?.message);
      } finally {
        setLoading(false);
      }
    },
    [isSuperAdmin, user?.id, broadcastCount]
  );

  useEffect(() => {
    if (!isSuperAdmin) return undefined;
    fetchActions({ autoOpenIfPending: true });

    const onOpen = () => {
      setOpen(true);
      fetchActions({ autoOpenIfPending: false });
    };
    const onSync = () => fetchActions({ autoOpenIfPending: false });

    window.addEventListener('hrms:open-required-actions', onOpen);
    window.addEventListener('hrms:payroll-sync', onSync);
    return () => {
      window.removeEventListener('hrms:open-required-actions', onOpen);
      window.removeEventListener('hrms:payroll-sync', onSync);
    };
  }, [isSuperAdmin, fetchActions]);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  if (!isSuperAdmin) return null;

  const counts = data?.counts || { leaves: 0, attendance: 0, joiners: 0, other: 0, total: 0 };
  const leaves = data?.pendingLeaves || [];
  const lowAttendance = data?.lowAttendanceToday || [];
  const lowJoiners = data?.lowJoinersToday || [];
  const otherApprovals = data?.otherPendingActions || [];

  const handleLeaveDecision = async (leaveItem, status) => {
    const reason = status === 'rejected' ? window.prompt(`Rejection reason for ${leaveItem.employeeName}:`) : null;
    if (status === 'rejected' && reason === null) return;

    const token = getAuthToken();
    if (!token) return;
    setBusyKey(`leave-${leaveItem.id}`);
    try {
      const res = await fetch(`${API_BASE}/leaves/${leaveItem.id}/status`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          status,
          rejection_reason: reason || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotice(json.error || 'Could not update leave request.');
        return;
      }
      showNotice(`${leaveItem.employeeName}'s leave ${status}.`);
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('hrms:payroll-sync'));
      await fetchActions();
    } catch {
      showNotice('Network error updating leave.');
    } finally {
      setBusyKey('');
    }
  };

  const handleAttendanceAction = async (emp, actionType) => {
    const token = getAuthToken();
    if (!token || !data?.date) return;
    setBusyKey(`att-${emp.id}-${actionType}`);
    try {
      const payload =
        actionType === 'mark_absent'
          ? {
              action: 'mark_absent',
              userIds: [emp.id],
              date: data.date,
              reason: 'Marked absent by Super Admin via Required Actions',
            }
          : {
              action: 'override_attendance_ontime',
              userId: emp.id,
              date: data.date,
              reason: 'Marked on-time by Super Admin via Required Actions',
            };
      const res = await fetch(`${API_BASE}/admin/permissions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        showNotice(json.error || 'Failed to update attendance.');
        return;
      }
      showNotice(json.message || 'Attendance updated.');
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('hrms:payroll-sync'));
      await fetchActions();
    } catch {
      showNotice('Network error updating attendance.');
    } finally {
      setBusyKey('');
    }
  };

  const goTo = (href) => {
    setOpen(false);
    router.push(href);
  };

  const showLeaves = activeTab === 'all' || activeTab === 'leaves';
  const showAttendance = activeTab === 'all' || activeTab === 'attendance';
  const showJoiners = activeTab === 'all' || activeTab === 'joiners';
  const showOther = activeTab === 'all' || activeTab === 'other';

  return (
    <AnimatePresence>
      {open && (
        <m.div
          key="sa-actions-backdrop"
          variants={backdropVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          role="dialog"
          aria-modal="true"
          aria-label="Super Admin Today's Required Actions"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 99998,
            background: 'rgba(15, 23, 42, 0.68)',
            backdropFilter: 'blur(5px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <m.div
            key="sa-actions-panel"
            variants={dialogVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            onClick={(e) => e.stopPropagation()}
            style={{
              background: '#FFFFFF',
              borderRadius: 22,
              width: '100%',
              maxWidth: 960,
              height: 'min(88dvh, 840px)',
              maxHeight: 'calc(100dvh - 32px)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
              boxShadow: '0 28px 60px rgba(15, 23, 42, 0.35)',
              border: '1px solid #E2E8F0',
            }}
          >
        {/* Modal Header */}
        <div
          style={{
            flexShrink: 0,
            background: 'linear-gradient(135deg, #0F172A 0%, #1E3A8A 100%)',
            color: '#FFFFFF',
            padding: '18px 22px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 42,
                height: 42,
                borderRadius: 12,
                background: 'rgba(255,255,255,0.14)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <ShieldAlert size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>
                  Super Admin · Today&apos;s Required Actions
                </h2>
                <span
                  style={{
                    background: counts.total > 0 ? '#F59E0B' : '#10B981',
                    color: '#0F172A',
                    borderRadius: 99,
                    padding: '2px 10px',
                    fontSize: 11.5,
                    fontWeight: 900,
                  }}
                >
                  {counts.total} {counts.total === 1 ? 'Action' : 'Actions'}
                </span>
              </div>
              <div style={{ fontSize: 12, opacity: 0.85, marginTop: 2 }}>
                Live view for {data?.date ? formatDateDMY(data.date) : 'Today'} (IST) · Leave approvals, attendance alerts, recruitment pace &amp; pending sign-offs
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={() => fetchActions()}
              disabled={loading}
              style={{
                background: 'rgba(255,255,255,0.14)',
                color: '#FFFFFF',
                border: '1px solid rgba(255,255,255,0.22)',
                borderRadius: 10,
                padding: '7px 12px',
                fontSize: 12,
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
              <span>{loading ? 'Refreshing...' : 'Refresh'}</span>
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close required actions popup"
              style={{
                background: 'rgba(255,255,255,0.14)',
                color: '#FFFFFF',
                border: '1px solid rgba(255,255,255,0.22)',
                borderRadius: 10,
                width: 34,
                height: 34,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <X size={17} />
            </button>
          </div>
        </div>

        {/* Summary Filter Tabs */}
        <div
          style={{
            flexShrink: 0,
            padding: '12px 20px',
            background: '#F8FAFC',
            borderBottom: '1px solid #E2E8F0',
            display: 'flex',
            gap: 8,
            flexWrap: 'wrap',
            alignItems: 'center',
          }}
        >
          {[
            { id: 'all', label: `All Required (${counts.total})`, activeBg: '#0F172A' },
            { id: 'leaves', label: `Pending Leaves (${counts.leaves})`, activeBg: '#2563EB' },
            { id: 'attendance', label: `Low Attendance (${counts.attendance})`, activeBg: '#DC2626' },
            { id: 'joiners', label: `Low Joiners / <40% (${counts.joiners})`, activeBg: '#7C3AED' },
            { id: 'other', label: `Other Approvals (${counts.other})`, activeBg: '#D97706' },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                style={{
                  borderRadius: 99,
                  padding: '6px 13px',
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: 'pointer',
                  border: active ? 'none' : '1px solid #CBD5E1',
                  background: active ? tab.activeBg : '#FFFFFF',
                  color: active ? '#FFFFFF' : '#334155',
                }}
              >
                {tab.label}
              </button>
            );
          })}
          {toast && (
            <span
              style={{
                marginLeft: 'auto',
                background: '#ECFDF5',
                color: '#065F46',
                border: '1px solid #A7F3D0',
                borderRadius: 99,
                padding: '4px 12px',
                fontSize: 12,
                fontWeight: 800,
              }}
            >
              {toast}
            </span>
          )}
        </div>

        {/* Scrollable Content */}
        <div
          style={{
            flex: '1 1 auto',
            minHeight: 0,
            padding: 20,
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {counts.total === 0 && !loading && (
            <div
              style={{
                background: '#F0FDF4',
                border: '1px solid #BBF7D0',
                borderRadius: 16,
                padding: '28px 20px',
                textAlign: 'center',
                color: '#166534',
                fontWeight: 700,
              }}
            >
              All caught up! No pending leaves, low attendance alerts, or approvals requiring action right now.
            </div>
          )}

          {/* 1. PENDING LEAVE APPROVALS */}
          {showLeaves && leaves.length > 0 && (
            <section style={{ border: '1px solid #BFDBFE', borderRadius: 16, overflow: 'hidden', marginBottom: 18 }}>
              <div
                style={{
                  background: '#EFF6FF',
                  padding: '10px 14px',
                  borderBottom: '1px solid #BFDBFE',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 900, fontSize: 13.5, color: '#1E3A8A' }}>
                  <Calendar size={16} />
                  <span>Leave Approvals Required ({leaves.length})</span>
                </div>
                <button
                  type="button"
                  onClick={() => goTo('/billing/leaves')}
                  style={{ background: 'transparent', border: 'none', color: '#1D4ED8', fontSize: 12, fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <span>Open Leave Management</span>
                  <ExternalLink size={12} />
                </button>
              </div>
              <QueuePresenceList style={{ display: 'flex', flexDirection: 'column' }}>
                {leaves.map((lv) => {
                  const busy = busyKey === `leave-${lv.id}`;
                  return (
                    <QueuePresenceItem
                      key={`lv-${lv.id}`}
                      itemKey={`lv-${lv.id}`}
                      style={{
                        padding: '10px 14px',
                        borderBottom: '1px solid #F1F5F9',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 12,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 800, fontSize: 13, color: '#0F172A' }}>
                          {lv.employeeName}{' '}
                          <span style={{ fontSize: 11.5, color: '#64748B', fontWeight: 700 }}>
                            ({lv.employeeId} · {lv.designation})
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: '#334155', marginTop: 2 }}>
                          <strong style={{ textTransform: 'capitalize' }}>{lv.type}</strong> ·{' '}
                          {formatDateDMY(lv.start)} to {formatDateDMY(lv.end)} ({lv.totalDays}d ·{' '}
                          {lv.unpaidDays > 0 ? `${lv.paidDays} paid / ${lv.unpaidDays} unpaid` : 'Paid'})
                          {lv.reason ? ` — "${lv.reason}"` : ''}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleLeaveDecision(lv, 'approved')}
                          className="btn btn-xs btn-green"
                        >
                          <Check size={12} /> Approve
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleLeaveDecision(lv, 'rejected')}
                          className="btn btn-xs btn-red"
                        >
                          <X size={12} /> Reject
                        </button>
                      </div>
                    </QueuePresenceItem>
                  );
                })}
              </QueuePresenceList>
            </section>
          )}

          {/* 2. LOW ATTENDANCE TODAY */}
          {showAttendance && lowAttendance.length > 0 && (
            <section style={{ border: '1px solid #FECACA', borderRadius: 16, overflow: 'hidden', marginBottom: 18 }}>
              <div
                style={{
                  background: '#FEF2F2',
                  padding: '10px 14px',
                  borderBottom: '1px solid #FECACA',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 900, fontSize: 13.5, color: '#991B1B' }}>
                  <UserX size={16} />
                  <span>Low Attendance Today ({lowAttendance.length})</span>
                </div>
                <button
                  type="button"
                  onClick={() => goTo('/billing/permissions')}
                  style={{ background: 'transparent', border: 'none', color: '#B91C1C', fontSize: 12, fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <span>Open Permissions Hub</span>
                  <ExternalLink size={12} />
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {lowAttendance.map((emp) => {
                  const busyPresent = busyKey === `att-${emp.id}-override_attendance_ontime`;
                  const busyAbsent = busyKey === `att-${emp.id}-mark_absent`;
                  return (
                    <div
                      key={emp.id}
                      style={{
                        padding: '10px 14px',
                        borderBottom: '1px solid #F1F5F9',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 12,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontWeight: 800, fontSize: 13, color: '#0F172A' }}>{emp.name}</span>
                          <span style={{ fontSize: 11, color: '#64748B', fontWeight: 700 }}>{emp.employeeId}</span>
                          <span
                            style={{
                              padding: '2px 8px',
                              borderRadius: 99,
                              fontSize: 10.5,
                              fontWeight: 800,
                              background: emp.issueType === 'late' ? '#FEF3C7' : '#FEE2E2',
                              color: emp.issueType === 'late' ? '#92400E' : '#991B1B',
                            }}
                          >
                            {emp.badge}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: '#475569', marginTop: 2 }}>{emp.detail}</div>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          disabled={busyPresent || busyAbsent}
                          onClick={() => handleAttendanceAction(emp, 'override_attendance_ontime')}
                          style={{
                            padding: '5px 10px',
                            borderRadius: 7,
                            fontSize: 11.5,
                            fontWeight: 800,
                            background: '#ECFDF5',
                            color: '#065F46',
                            border: '1px solid #A7F3D0',
                            cursor: 'pointer',
                          }}
                        >
                          ⚡ Mark Present
                        </button>
                        {emp.issueType !== 'absent' && (
                          <button
                            type="button"
                            disabled={busyPresent || busyAbsent}
                            onClick={() => handleAttendanceAction(emp, 'mark_absent')}
                            style={{
                              padding: '5px 10px',
                              borderRadius: 7,
                              fontSize: 11.5,
                              fontWeight: 800,
                              background: '#FEF2F2',
                              color: '#DC2626',
                              border: '1px solid #FECACA',
                              cursor: 'pointer',
                            }}
                          >
                            🚫 Mark Absent
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 3. LOW JOINERS & <40% TARGET PACE TODAY */}
          {showJoiners && lowJoiners.length > 0 && (
            <section style={{ border: '1px solid #DDD6FE', borderRadius: 16, overflow: 'hidden', marginBottom: 18 }}>
              <div
                style={{
                  background: '#F5F3FF',
                  padding: '10px 14px',
                  borderBottom: '1px solid #DDD6FE',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 900, fontSize: 13.5, color: '#5B21B6' }}>
                  <TrendingDown size={16} />
                  <span>Low Joiners &amp; &lt;40% Recruitment Pace Today ({lowJoiners.length})</span>
                </div>
                <button
                  type="button"
                  onClick={() => goTo('/campaign/targets')}
                  style={{ background: 'transparent', border: 'none', color: '#6D28D9', fontSize: 12, fontWeight: 800, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <span>Open Recruitment Targets</span>
                  <ExternalLink size={12} />
                </button>
              </div>
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: '#FAF5FF', borderBottom: '1px solid #EDE9FE', color: '#5B21B6', textAlign: 'left' }}>
                      <th style={{ padding: '7px 12px' }}>Recruiter</th>
                      <th style={{ padding: '7px 8px', textAlign: 'center' }}>Score</th>
                      <th style={{ padding: '7px 8px', textAlign: 'center' }}>Calls</th>
                      <th style={{ padding: '7px 8px', textAlign: 'center' }}>Interviews</th>
                      <th style={{ padding: '7px 8px', textAlign: 'center' }}>Walk-ins</th>
                      <th style={{ padding: '7px 8px', textAlign: 'center' }}>Selected</th>
                      <th style={{ padding: '7px 8px', textAlign: 'center' }}>Joined</th>
                    </tr>
                  </thead>
                  <tbody>
                    {lowJoiners.map((r) => (
                      <tr key={r.id} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '8px 12px' }}>
                          <div style={{ fontWeight: 800, color: '#0F172A' }}>{r.name}</div>
                          <div style={{ fontSize: 11, color: '#64748B' }}>{r.employeeId} · {r.designation}</div>
                        </td>
                        <td style={{ padding: '8px', textAlign: 'center' }}>
                          <span
                            style={{
                              padding: '2px 8px',
                              borderRadius: 99,
                              fontWeight: 800,
                              fontSize: 11,
                              background: r.isBelow40 ? '#FEE2E2' : '#FEF3C7',
                              color: r.isBelow40 ? '#DC2626' : '#B45309',
                            }}
                          >
                            {r.pct}%
                          </span>
                        </td>
                        <td style={{ padding: '8px', textAlign: 'center', fontWeight: 700 }}>{r.calls}/{r.targets.calls}</td>
                        <td style={{ padding: '8px', textAlign: 'center', fontWeight: 700 }}>{r.itvs}/{r.targets.itvs}</td>
                        <td style={{ padding: '8px', textAlign: 'center', fontWeight: 700 }}>{r.walks}/{r.targets.walks}</td>
                        <td style={{ padding: '8px', textAlign: 'center', fontWeight: 700 }}>{r.sels}/{r.targets.sels}</td>
                        <td style={{ padding: '8px', textAlign: 'center', fontWeight: 800, color: r.jnds === 0 ? '#DC2626' : '#059669' }}>
                          {r.jnds}/{r.targets.jnds}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 4. OTHER PENDING APPROVALS */}
          {showOther && otherApprovals.length > 0 && (
            <section style={{ border: '1px solid #FDE68A', borderRadius: 16, overflow: 'hidden', marginBottom: 6 }}>
              <div
                style={{
                  background: '#FFFBEB',
                  padding: '10px 14px',
                  borderBottom: '1px solid #FDE68A',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  fontWeight: 900,
                  fontSize: 13.5,
                  color: '#92400E',
                }}
              >
                <Clock size={16} />
                <span>Pending Invoices, Timesheets, Expenses &amp; IT Reviews ({otherApprovals.length})</span>
              </div>
              <div>
                {otherApprovals.map((item) => (
                  <div
                    key={item.id}
                    style={{
                      padding: '10px 14px',
                      borderBottom: '1px solid #F1F5F9',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span
                          style={{
                            padding: '2px 8px',
                            borderRadius: 6,
                            fontSize: 10.5,
                            fontWeight: 800,
                            background: '#FEF3C7',
                            color: '#B45309',
                          }}
                        >
                          {item.badge}
                        </span>
                        <span style={{ fontWeight: 800, fontSize: 13, color: '#0F172A' }}>{item.title}</span>
                      </div>
                      <div style={{ fontSize: 12, color: '#64748B', marginTop: 2 }}>{item.subtitle}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => goTo(item.href)}
                      style={{
                        padding: '5px 12px',
                        borderRadius: 8,
                        fontSize: 11.5,
                        fontWeight: 800,
                        background: '#0F172A',
                        color: '#FFFFFF',
                        border: 'none',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                      }}
                    >
                      <span>Review</span>
                      <ExternalLink size={11} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            flexShrink: 0,
            padding: '12px 20px',
            background: '#F8FAFC',
            borderTop: '1px solid #E2E8F0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <span style={{ fontSize: 12, color: '#64748B', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <AlertTriangle size={14} style={{ color: '#F59E0B' }} />
            Reopen anytime from the Required Actions button in the top bar.
          </span>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="btn btn-dark"
          >
            Close
          </button>
        </div>
      </m.div>
    </m.div>
      )}
    </AnimatePresence>
  );
}
