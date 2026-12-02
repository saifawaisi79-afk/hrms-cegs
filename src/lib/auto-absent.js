/**
 * Auto-mark employees absent when they do not clock in on a working day
 * (and have neither an approved leave nor an HR Permission override).
 */

import { formatInOfficeTz, istIsoDate } from '@/lib/ist-time';

export const TODAY_ABSENT_AFTER_HOUR = 19; // 7:00 PM IST
export const ABSENT_LOOKBACK_DAYS = 45;

/** Calendar date in Asia/Kolkata (not server UTC). */
export function toIsoDate(d = new Date()) {
  return istIsoDate(d);
}

export function parseIsoDate(iso) {
  const [y, m, d] = String(iso || '').split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

/** Sundays are office holidays — skip. */
export function isWorkingDay(dateOrIso) {
  const d = typeof dateOrIso === 'string' ? parseIsoDate(dateOrIso) : dateOrIso;
  if (!d || Number.isNaN(d.getTime())) return false;
  return d.getDay() !== 0;
}

export function listWorkingDatesBack(now = new Date(), lookback = ABSENT_LOOKBACK_DAYS) {
  const dates = [];
  const { date: todayIst } = formatInOfficeTz(now);
  const [y, m, day] = todayIst.split('-').map(Number);
  const cursor = new Date(y, m - 1, day);
  for (let i = 0; i < lookback; i++) {
    const d = new Date(cursor);
    d.setDate(cursor.getDate() - i);
    if (isWorkingDay(d)) dates.push(toIsoDate(d));
  }
  return dates;
}

export function isActiveStaff(user) {
  if (!user) return false;
  const status = String(user.status || 'active').toLowerCase();
  if (status === 'inactive') return false;
  return true;
}

export function joinedOnOrBefore(user, isoDate) {
  const joined = String(user.joining_date || user.joined || '').slice(0, 10);
  if (!joined) return true;
  return joined <= isoDate;
}

export function isOnApprovedLeave(leaves, user, isoDate) {
  const uid = String(user?.id || user?._id || '');
  const name = String(user?.name || '').trim().toLowerCase();
  return (leaves || []).some((l) => {
    if (String(l.status || '').toLowerCase() !== 'approved') return false;
    const sameUser =
      String(l.uid || l.user_id || '') === uid ||
      String(l.employee_name || '').trim().toLowerCase() === name;
    if (!sameUser) return false;
    const start = String(l.start || l.start_date || '').slice(0, 10);
    const end = String(l.end || l.end_date || start).slice(0, 10);
    if (!start) return false;
    return isoDate >= start && isoDate <= end;
  });
}

/** True if employee has a genuine punch or HR override (present/late/half_day) — ignores legacy sheet-only rows without clock-in. */
export function hasAttended(attendance, userId, isoDate) {
  return (attendance || []).some((a) => {
    if (String(a.uid || a.user_id) !== String(userId)) return false;
    if (String(a.date).slice(0, 10) !== isoDate) return false;
    const status = String(a.status || '').toLowerCase();
    if (!['present', 'late', 'half_day'].includes(status)) return false;
    const src = String(a.source || 'clock').toLowerCase();
    if (src === 'sheet' && !a.in && !a.check_in_time) return false;
    return true;
  });
}

/** True if any genuine attendance or absent row exists for that day (ignores unpunched sheet rows). */
export function hasAttendanceRow(attendance, userId, isoDate) {
  return (attendance || []).some((a) => {
    if (String(a.uid || a.user_id) !== String(userId)) return false;
    if (String(a.date).slice(0, 10) !== isoDate) return false;
    const src = String(a.source || 'clock').toLowerCase();
    if (src === 'sheet' && !a.in && !a.check_in_time) return false;
    return true;
  });
}

function namesMatch(a, b) {
  const x = String(a || '').trim().toLowerCase();
  const y = String(b || '').trim().toLowerCase();
  if (!x || !y) return false;
  if (x === y) return true;
  if (x.includes(y) || y.includes(x)) return true;
  const nx = x.replace(/[^a-z]/g, '');
  const ny = y.replace(/[^a-z]/g, '');
  if (nx.length >= 3 && ny.length >= 3 && (nx.includes(ny) || ny.includes(nx))) return true;
  const tokens = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z\s]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length >= 3);
  const ta = tokens(a);
  const tb = tokens(b);
  return ta.some((t) => tb.some((u) => t === u || t.startsWith(u) || u.startsWith(t)));
}

/** Kept for API compatibility; sheet rows alone no longer override missing clock-ins. */
export function hasSheetWork() {
  return false;
}

/**
 * Whether we should auto-absent for this calendar date yet.
 * Past working days: yes. Today: only after TODAY_ABSENT_AFTER_HOUR.
 */
export function shouldEvaluateDate(isoDate, now = new Date()) {
  if (!isWorkingDay(isoDate)) return false;
  const today = toIsoDate(now);
  if (isoDate < today) return true;
  if (isoDate > today) return false;
  return formatInOfficeTz(now).hour >= TODAY_ABSENT_AFTER_HOUR;
}

export function findMissingAbsentees({
  users = [],
  attendance = [],
  leaves = [],
  candidates = [],
  now = new Date(),
  lookback = ABSENT_LOOKBACK_DAYS,
} = {}) {
  const dates = listWorkingDatesBack(now, lookback).filter((d) => shouldEvaluateDate(d, now));
  const staff = (users || []).filter(isActiveStaff);
  const missing = [];

  for (const date of dates) {
    for (const user of staff) {
      const uid = user.id || user._id;
      if (!uid) continue;
      if (!joinedOnOrBefore(user, date)) continue;
      if (isOnApprovedLeave(leaves, user, date)) continue;
      if (hasAttended(attendance, uid, date)) continue;
      // Already have an absent row — do not duplicate
      if (hasAttendanceRow(attendance, uid, date)) continue;
      missing.push({
        uid: String(uid),
        date,
        name: user.name || 'Staff',
        employee_id: user.employee_id || user.eid || '',
      });
    }
  }
  return missing;
}

export function buildAbsentAttendanceRecords(missing, seed = Date.now()) {
  return (missing || []).map((m, i) => ({
    id: `absent_${m.uid}_${m.date}`,
    uid: m.uid,
    date: m.date,
    in: null,
    out: null,
    status: 'absent',
    hrs: 0,
    auto: true,
    note: 'Auto-marked absent — no login / clock-in',
    created_at: new Date(seed + i).toISOString(),
  }));
}

export function buildAbsentCalendarEvents(absentRecords, users = []) {
  return (absentRecords || [])
    .filter((a) => String(a.status || '').toLowerCase() === 'absent')
    .map((a) => {
      const emp =
        (users || []).find(
          (u) => String(u.id) === String(a.uid) || String(u._id) === String(a.uid)
        ) || {};
      const name = emp.name || a.name || 'Staff Member';
      return {
        id: `absent_evt_${a.uid}_${a.date}`,
        title: `Absent - ${name}`,
        type: 'absent',
        date: String(a.date).slice(0, 10),
        person: name,
        icon: 'clock',
        badgeColor: '#DC2626',
        badgeBg: '#FEE2E2',
        notes: a.note || (a.auto ? 'Auto-marked absent (no login / attendance clock-in)' : 'Marked absent'),
      };
    });
}

/**
 * Remove duplicate/stale absent rows when a genuine clock punch/override OR approved leave exists.
 */
export function purgeFalseAutoAbsents(attendance = [], users = [], _candidates = [], leaves = []) {
  const presentKeys = new Set(
    (attendance || [])
      .filter((a) => {
        const status = String(a.status || '').toLowerCase();
        if (!['present', 'late', 'half_day'].includes(status)) return false;
        const src = String(a.source || 'clock').toLowerCase();
        return !(src === 'sheet' && !a.in && !a.check_in_time);
      })
      .map((a) => `${a.uid || a.user_id}_${String(a.date).slice(0, 10)}`)
  );

  return (attendance || []).filter((a) => {
    const src = String(a.source || 'clock').toLowerCase();
    if (src === 'sheet' && !a.in && !a.check_in_time) return false;
    if (String(a.status || '').toLowerCase() !== 'absent') return true;
    const uid = String(a.uid || a.user_id);
    const date = String(a.date).slice(0, 10);
    if (presentKeys.has(`${uid}_${date}`)) return false;
    if (a.auto && Array.isArray(leaves) && leaves.length > 0) {
      const user = (users || []).find((u) => String(u.id || u._id) === uid);
      if (user && isOnApprovedLeave(leaves, user, date)) return false;
    }
    return true;
  });
}

/**
 * Reconcile: purge false absents, then add genuine missing absents.
 */
export function reconcileAutoAbsents(attendance, users, leaves, candidates, now = new Date()) {
  const cleaned = purgeFalseAutoAbsents(attendance, users, candidates);
  const missing = findMissingAbsentees({
    users,
    attendance: cleaned,
    leaves,
    candidates,
    now,
  });
  if (!missing.length) {
    return {
      nextAttendance: cleaned,
      added: [],
      removed: (attendance || []).length - cleaned.length,
    };
  }
  const added = buildAbsentAttendanceRecords(missing);
  return {
    nextAttendance: [...added, ...cleaned],
    added,
    removed: (attendance || []).length - cleaned.length,
  };
}

/** @deprecated use reconcileAutoAbsents */
export function mergeAutoAbsents(attendance, users, leaves, now = new Date(), candidates = []) {
  return reconcileAutoAbsents(attendance, users, leaves, candidates, now);
}
