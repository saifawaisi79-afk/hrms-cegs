'use client';

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Store } from '@/components/hrms/HrmsLegacy';
import { API_BASE, AUTH_TOKEN_KEY, clearAuthStorage, getAuthToken, setAuthToken } from '@/lib/auth-client';
import { buildNavConfig, pathForView, portalMatchesRole, homePathForPortal, portalLabel, portalMismatchMessage, safeInternalNextPath } from '@/lib/nav';

const AppContext = createContext(null);

function normalizeAvatar(url, seed = 'user') {
  if (!url || String(url).includes('dev_saif')) {
    return `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(seed)}`;
  }
  return url;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}

export function AppProvider({ children }) {
  const router = useRouter();
  const [db, setDb] = useState(() => {
    try {
      return Store.load();
    } catch {
      return Store.load?.() || {};
    }
  });
  const [user, setUser] = useState(() => {
    try {
      const u = Store.get('currentUser') || null;
      if (!u) return null;
      return { ...u, avatar: normalizeAvatar(u.avatar, u.name || u.email) };
    } catch {
      return null;
    }
  });
  const [ready, setReady] = useState(false);
  const [quickViewUser, setQuickViewUser] = useState(null);
  const [chatTargetUser, setChatTargetUser] = useState(null);
  const [chatTargetGroup, setChatTargetGroup] = useState(null);
  const [showMessengerInbox, setShowMessengerInbox] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);

  const save = useCallback((key, val) => {
    setDb((prev) => {
      const next = { ...prev, [key]: val };
      Store.set(key, val);
      return next;
    });
  }, []);

  const navigate = useCallback(
    (viewKey) => {
      const path = pathForView(viewKey);
      router.push(path);
    },
    [router]
  );

  // Validate JWT on boot — no silent remint / auto-login
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const token = getAuthToken();
      const storedUser = (() => {
        try {
          return Store.get('currentUser');
        } catch {
          return null;
        }
      })();

      let hasValidJwt = false;

      if (token) {
        try {
          const res = await fetch(`${API_BASE}/auth/session`, {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            hasValidJwt = true;
            try {
              const sessionData = await res.json();
              if (sessionData?.user) {
                const su = sessionData.user;
                const refreshed = {
                  ...(storedUser || {}),
                  id: su.id || storedUser?.id,
                  employee_id: su.employee_id || storedUser?.employee_id,
                  eid: su.employee_id || storedUser?.eid,
                  name: su.name || storedUser?.name,
                  email: su.email || storedUser?.email,
                  role: su.role || storedUser?.role,
                  designation: su.designation || storedUser?.designation,
                  title: su.designation || storedUser?.title,
                  joining_date: su.joining_date || storedUser?.joining_date,
                  contact: su.contact || storedUser?.contact,
                  phone: su.contact || storedUser?.phone,
                  status: su.status || storedUser?.status || 'active',
                  basic_salary: su.basic_salary ?? storedUser?.basic_salary ?? 0,
                  salary: su.basic_salary ?? su.salary ?? storedUser?.salary ?? 0,
                  allowances: su.allowances ?? storedUser?.allowances ?? 0,
                  address: su.address || storedUser?.address || '',
                  dob: su.dob || storedUser?.dob || '',
                  employment_type: su.employment_type || storedUser?.employment_type || 'full_time',
                  login_time: su.login_time || storedUser?.login_time || '10:00',
                  bank_name: su.bank_name || storedUser?.bank_name || '',
                  bankName: su.bank_name || storedUser?.bankName || '',
                  account_number: su.account_number || storedUser?.account_number || '',
                  bankAccount: su.account_number || storedUser?.bankAccount || '',
                  ifsc_code: su.ifsc_code || storedUser?.ifsc_code || '',
                  bankIfsc: su.ifsc_code || storedUser?.bankIfsc || '',
                  emergency_contact: su.emergency_contact || storedUser?.emergency_contact || '',
                  emergencyPhone: su.emergency_contact || storedUser?.emergencyPhone || '',
                  avatar: su.avatar_url || storedUser?.avatar_url || storedUser?.avatar || normalizeAvatar(null, su.name || su.email),
                  avatar_url: su.avatar_url || storedUser?.avatar_url || storedUser?.avatar || '',
                  must_change_password: su.must_change_password || 0,
                };
                if (!cancelled) {
                  setUser(refreshed);
                  Store.set('currentUser', refreshed);
                }
                if (!cancelled) setReady(true);
                return;
              }
            } catch {}
          } else {
            clearAuthStorage();
            try {
              localStorage.removeItem(AUTH_TOKEN_KEY);
            } catch {}
          }
        } catch {
          // offline — keep existing JWT session
          hasValidJwt = true;
        }
      }

      if (!hasValidJwt) {
        clearAuthStorage();
        Store.set('currentUser', null);
        if (!cancelled) setUser(null);
      } else if (storedUser) {
        const fixed = {
          ...storedUser,
          avatar: normalizeAvatar(storedUser.avatar, storedUser.name || storedUser.email),
        };
        if (!cancelled) {
          setUser(fixed);
          if (fixed.avatar !== storedUser.avatar) {
            Store.set('currentUser', fixed);
          }
        }
      }

      if (!cancelled) setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    window.changeHrmsView = (v = 'dashboard') => navigate(v);
    return () => {
      try {
        delete window.changeHrmsView;
      } catch {}
    };
  }, [navigate]);

  const openChatWithUser = useCallback((targetUser) => {
    setQuickViewUser(null);
    setChatTargetGroup(null);
    setChatTargetUser(targetUser);
    setShowMessengerInbox(true);
  }, []);

  const openChatWithGroup = useCallback((targetGroup) => {
    setQuickViewUser(null);
    setChatTargetUser(null);
    setChatTargetGroup(targetGroup);
    setShowMessengerInbox(true);
  }, []);

  const login = async (email, pass, selectedPortal = null, options = {}) => {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanPass = String(pass || '').trim();
    const workMode = options.workMode === 'WFO' ? 'WFO' : 'WFH';
    const locationToken = options.locationToken || undefined;

    if (!cleanEmail) {
      return { ok: false, error: 'Please enter your official email address.' };
    }
    if (!cleanPass || cleanPass.length < 6) {
      return { ok: false, error: 'Please enter your password (minimum 6 characters).' };
    }
    if (!selectedPortal) {
      return { ok: false, error: 'Please select a portal to sign in.' };
    }
    if (workMode === 'WFO' && !locationToken) {
      return { ok: false, error: 'Verify office location for Work From Office login.' };
    }

    try {
      const res = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: cleanEmail,
          password: cleanPass,
          portal: selectedPortal,
          workMode,
          ...(workMode === 'WFO' ? { locationToken } : {}),
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        const fallbackMsg = res.status >= 500
          ? 'Server error occurred during sign-in. Please try again.'
          : 'Invalid email or password.';
        return { ok: false, error: data.error || fallbackMsg };
      }

      const apiUser = data.user;
      if (!data.token || !apiUser) {
        return { ok: false, error: 'Login failed: no session token returned from server.' };
      }

      const accountRole = apiUser.role || 'employee';
      if (!portalMatchesRole(selectedPortal, accountRole)) {
        return { ok: false, error: portalMismatchMessage(selectedPortal) };
      }
      const safeNext = safeInternalNextPath(options.next);
      const destinationPath = safeNext || data.homePath || homePathForPortal(accountRole);

      setAuthToken(data.token);

      const existingIdx = db.users.findIndex((x) => String(x.email).toLowerCase() === cleanEmail);
      let updatedUserList = [...db.users];
      const formattedUser = {
        id: apiUser.id || Date.now(),
        employee_id: apiUser.employee_id || apiUser.employeeId || 'EMP-NEW',
        eid: apiUser.employee_id || apiUser.employeeId || 'EMP-NEW',
        name: apiUser.name || cleanEmail.split('@')[0],
        email: cleanEmail,
        role: accountRole,
        designation: apiUser.designation || 'Team Member',
        title: apiUser.designation || 'Team Member',
        joining_date: apiUser.joining_date || '',
        contact: apiUser.contact || '',
        phone: apiUser.contact || '',
        status: apiUser.status || 'active',
        basic_salary: apiUser.basic_salary ?? 0,
        salary: apiUser.basic_salary ?? apiUser.salary ?? 0,
        allowances: apiUser.allowances ?? 0,
        address: apiUser.address || '',
        dob: apiUser.dob || '',
        employment_type: apiUser.employment_type || 'full_time',
        login_time: apiUser.login_time || '10:00',
        bank_name: apiUser.bank_name || '',
        bankName: apiUser.bank_name || '',
        account_number: apiUser.account_number || '',
        bankAccount: apiUser.account_number || '',
        ifsc_code: apiUser.ifsc_code || '',
        bankIfsc: apiUser.ifsc_code || '',
        emergency_contact: apiUser.emergency_contact || '',
        emergencyPhone: apiUser.emergency_contact || '',
        must_change_password: apiUser.must_change_password || 0,
        workMode: apiUser.workMode || workMode,
        avatar:
          apiUser.avatar_url ||
          `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(apiUser.name || cleanEmail)}`,
      };

      if (existingIdx >= 0) {
        updatedUserList[existingIdx] = { ...updatedUserList[existingIdx], ...formattedUser };
      } else {
        updatedUserList.unshift(formattedUser);
      }

      save('users', updatedUserList);
      setUser(formattedUser);
      Store.set('currentUser', formattedUser);
      router.push(destinationPath);
      return { ok: true, homePath: destinationPath };
    } catch (err) {
      console.warn('Login request failed:', err);
      return { ok: false, error: 'Unable to reach the login server. Please check your connection and try again.' };
    }
  };

  const logout = useCallback(() => {
    Store.set('currentUser', null);
    clearAuthStorage();
    try {
      localStorage.removeItem(AUTH_TOKEN_KEY);
    } catch {}
    setUser(null);
    setShowLogoutModal(false);
    router.push('/login');
  }, [router]);

  const nav = useMemo(() => buildNavConfig(user, db), [user, db]);

  const unread = (db.notifications || []).filter((n) => !n.read && (!n.to || n.to === user?.id)).length;
  const unreadMsgCount = (db.messages || []).filter((m) => {
    const myIdStr = String(user?.id || '');
    if (!myIdStr || String(m.fromId) === myIdStr) return false;
    if (m.groupId || m.group_id) {
      const readList = (m.readBy || m.read_by || []).map((id) => String(id));
      return !readList.includes(myIdStr);
    }
    return String(m.toId) === myIdStr && !m.read;
  }).length;

  // Sync employee directory from MongoDB (production source of truth)
  useEffect(() => {
    if (!user?.id) return undefined;
    const token = getAuthToken();
    if (!token) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/employees`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || cancelled) return;
        const rows = await res.json();
        if (!Array.isArray(rows) || cancelled) return;
        const mapped = rows.map((u) => ({
          id: u.id,
          employee_id: u.employee_id,
          employeeId: u.employee_id,
          eid: u.employee_id,
          name: u.name,
          email: u.email,
          role: u.role,
          designation: u.designation,
          title: u.designation,
          department_id: u.department_id,
          department_name: u.department_name,
          deptName: u.department_name || 'General Operations',
          joining_date: u.joining_date,
          joined: u.joining_date,
          contact: u.contact,
          phone: u.contact,
          status: u.status || 'active',
          avatar: u.avatar_url,
          avatar_url: u.avatar_url,
          employment_type: u.employment_type || 'full_time',
          login_time: u.login_time || '10:00',
          address: u.address || '',
          dob: u.dob || '',
          basic_salary: u.basic_salary ?? 0,
          salary: u.basic_salary ?? 0,
          allowances: u.allowances ?? 0,
          bank_name: u.bank_name,
          bankName: u.bank_name,
          account_number: u.account_number,
          bankAccount: u.account_number,
          ifsc_code: u.ifsc_code,
          bankIfsc: u.ifsc_code,
          emergency_contact: u.emergency_contact,
          emergencyPhone: u.emergency_contact,
          must_change_password: u.must_change_password || 0,
          last_login: u.last_login,
        }));
        save('users', mapped);

        // Keep logged-in session user in sync with onboarded Mongo fields
        const me = mapped.find(
          (row) =>
            String(row.id) === String(user.id) ||
            String(row.email || '').toLowerCase() === String(user.email || '').toLowerCase()
        );
        if (me && !cancelled) {
          const activeAvatar = user?.avatar_url || user?.avatar;
          const incomingAvatar = me.avatar_url || me.avatar;
          const resolvedAvatar = (activeAvatar && String(activeAvatar).startsWith('data:'))
            ? activeAvatar
            : (incomingAvatar || activeAvatar);
          const merged = {
            ...user,
            ...me,
            avatar: resolvedAvatar,
            avatar_url: resolvedAvatar,
          };
          setUser(merged);
          try {
            Store.set('currentUser', merged);
          } catch {}
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id, save]);

  useEffect(() => {
    if (!user?.id) return undefined;
    const token = getAuthToken();
    if (!token) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${API_BASE}/notifications`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || cancelled) return;
        const rows = await res.json();
        if (!Array.isArray(rows) || cancelled) return;
        const mapped = rows.map((n) => ({
          id: n.id || n._id,
          to: n.recipient_id || n.to,
          title: n.title,
          msg: n.message || n.msg,
          type: n.type || 'Campaign',
          read: n.is_read || n.read ? 1 : 0,
          at: n.created_at || n.at,
          dedupeKey: n.dedupeKey || null,
        }));
        setDb((prev) => {
          const existing = prev.notifications || [];
          const byKey = new Map();
          existing.forEach((x) => {
            const k = x.dedupeKey ? `d:${x.dedupeKey}` : `i:${x.id}`;
            byKey.set(k, x);
          });
          mapped.forEach((n) => {
            const k = n.dedupeKey ? `d:${n.dedupeKey}` : `i:${n.id}`;
            byKey.set(k, { ...(byKey.get(k) || {}), ...n });
          });
          const next = [...byKey.values()];
          Store.set('notifications', next);
          return { ...prev, notifications: next };
        });
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  // Persist attendance warnings + payroll deductions from Mongo (not localStorage-only)
  useEffect(() => {
    if (!user?.id) return undefined;
    const token = getAuthToken();
    if (!token) return undefined;
    let cancelled = false;
    const pull = async () => {
      try {
        const activeToken = getAuthToken() || token;
        const [warnRes, payRes, leaveRes, attRes] = await Promise.all([
          fetch(`${API_BASE}/attendance-warnings`, {
            headers: { Authorization: `Bearer ${activeToken}` },
          }),
          fetch(`${API_BASE}/payroll`, {
            headers: { Authorization: `Bearer ${activeToken}` },
          }),
          fetch(`${API_BASE}/leaves`, {
            headers: { Authorization: `Bearer ${activeToken}` },
          }),
          fetch(`${API_BASE}/attendance`, {
            headers: { Authorization: `Bearer ${activeToken}` },
          }),
        ]);
        if (cancelled) return;
        if (warnRes.ok) {
          const rows = await warnRes.json();
          if (Array.isArray(rows) && !cancelled) {
            setDb((prev) => {
              Store.set('attendanceWarnings', rows);
              return { ...prev, attendanceWarnings: rows };
            });
          }
        }
        if (attRes.ok) {
          const attRows = await attRes.json().catch(() => []);
          if (Array.isArray(attRows) && !cancelled) {
            const mappedAtt = attRows.map((a) => {
              const rawSource = String(a.source || (a.status === 'absent' ? 'auto' : 'clock')).toLowerCase();
              const isSheet = rawSource === 'sheet' && !a.in && !a.check_in_time;
              return {
                ...a,
                id: a.id || a._id,
                uid: a.uid || a.user_id,
                date: a.date,
                in: isSheet ? null : (a.in || a.check_in_time || null),
                out: isSheet ? null : (a.out || a.check_out_time || null),
                status: isSheet ? 'absent' : a.status,
                hrs: isSheet ? 0 : (a.hrs ?? a.work_hours ?? 0),
                auto: isSheet || rawSource === 'auto',
                source: isSheet ? 'auto' : rawSource,
              };
            });
            setDb((prev) => {
              Store.set('attendance', mappedAtt);
              return { ...prev, attendance: mappedAtt };
            });
          }
        }
        if (leaveRes.ok) {
          const data = await leaveRes.json().catch(() => ({}));
          const rawLeaves = Array.isArray(data) ? data : data.leaves || [];
          if (Array.isArray(rawLeaves) && !cancelled) {
            const mappedLeaves = rawLeaves.map((l) => ({
              id: l.id || l._id,
              uid: l.uid || l.user_id,
              user_id: l.user_id || l.uid,
              type: l.type || l.leave_type,
              start: l.start || l.start_date,
              end: l.end || l.end_date,
              reason: l.reason || '',
              status: l.status || 'pending',
              applied: l.applied || l.applied_date,
              payType: l.payType || l.pay_type,
              paidDays: l.paidDays ?? l.paid_days ?? 0,
              unpaidDays: l.unpaidDays ?? l.unpaid_days ?? 0,
              totalDays: l.totalDays ?? l.total_days ?? 0,
              employee_name: l.employee_name,
              employee_title: l.employee_title || l.designation,
              avatar_url: l.avatar_url,
              note: l.rejection_reason || l.note || '',
            }));
            setDb((prev) => {
              Store.set('leaves', mappedLeaves);
              return { ...prev, leaves: mappedLeaves };
            });
          }
        }
        if (payRes.ok) {
          const rows = await payRes.json();
          if (Array.isArray(rows) && !cancelled) {
            const mapped = rows.map((p) => ({
              ...p,
              uid: p.uid || p.user_id,
              basic: p.basic ?? p.basic_salary,
              net: p.net ?? p.net_salary,
              deductions: p.deductions ?? 0,
              attendanceWarnings: p.attendanceWarnings ?? p.attendance_warnings ?? 0,
              halfDaysCut: p.halfDaysCut ?? p.half_days_cut ?? 0,
              attendancePenalty:
                p.attendancePenalty ??
                p.attendance_penalty ??
                Math.max(0, (p.deductions ?? 0) - (p.leaveDeduction ?? p.leave_deduction ?? 0)),
              unpaidLeaveDays: p.unpaidLeaveDays ?? p.unpaid_leave_days ?? 0,
              leaveDeduction: p.leaveDeduction ?? p.leave_deduction ?? 0,
            }));
            setDb((prev) => {
              const validUserIds = new Set((prev.users || []).map((u) => String(u.id || u._id)));
              const filtered = mapped.filter((p) => {
                const uidStr = String(p.uid || p.user_id || '');
                return validUserIds.size === 0 || validUserIds.has(uidStr);
              });
              Store.set('payroll', filtered);
              return { ...prev, payroll: filtered };
            });
          }
        }
      } catch {}
    };
    pull();
    const onPayrollSync = () => { pull(); };
    if (typeof window !== 'undefined') {
      window.addEventListener('hrms:payroll-sync', onPayrollSync);
    }
    return () => {
      cancelled = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener('hrms:payroll-sync', onPayrollSync);
      }
    };
  }, [user?.id]);

  // Sync live chat & groups from Mongo so both parties share the same inbox in real-time
  useEffect(() => {
    if (!user?.id) return undefined;
    const token = getAuthToken();
    if (!token) return undefined;
    let cancelled = false;

    const pull = async () => {
      try {
        if (typeof document !== 'undefined' && document.hidden) return;
        const res = await fetch(`${API_BASE}/messages?limit=60`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (Array.isArray(data) && !cancelled) {
          setDb((prev) => {
            const map = new Map();
            (prev.messages || []).forEach((m) => map.set(m.id || `${m.fromId}-${m.time}`, m));
            data.forEach((m) => map.set(m.id || `${m.fromId}-${m.time}`, m));
            const merged = Array.from(map.values());
            Store.set('messages', merged);
            return { ...prev, messages: merged };
          });
        }
      } catch {}
    };

    const pullGroups = async () => {
      try {
        if (typeof document !== 'undefined' && document.hidden) return;
        const res = await fetch(`${API_BASE}/chat-groups`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (Array.isArray(data) && !cancelled) {
          save('chatGroups', data);
        }
      } catch {}
    };

    pull();
    pullGroups();

    // Responsive poll (8s messages, 20s groups) that automatically pauses when browser tab is hidden
    const msgTimer = setInterval(pull, 8000);
    const grpTimer = setInterval(pullGroups, 20000);

    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && !document.hidden) {
        pull();
        pullGroups();
      }
    };
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      cancelled = true;
      clearInterval(msgTimer);
      clearInterval(grpTimer);
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, [user?.id, save]);

  const pageProps = useMemo(
    () => ({
      db,
      save,
      user,
      setUser,
      setView: navigate,
      setQuickViewUser,
      setChatTargetUser,
      openChatWithUser,
      chatTargetGroup,
      setChatTargetGroup,
      openChatWithGroup,
      setShowMessengerInbox,
    }),
    [db, save, user, setUser, navigate, openChatWithUser, chatTargetGroup, openChatWithGroup, setShowMessengerInbox]
  );

  const value = {
    ready,
    db,
    save,
    user,
    setUser,
    login,
    logout,
    navigate,
    nav,
    unread,
    unreadMsgCount,
    quickViewUser,
    setQuickViewUser,
    chatTargetUser,
    setChatTargetUser,
    chatTargetGroup,
    setChatTargetGroup,
    showMessengerInbox,
    setShowMessengerInbox,
    showLogoutModal,
    setShowLogoutModal,
    openChatWithUser,
    openChatWithGroup,
    pageProps,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
