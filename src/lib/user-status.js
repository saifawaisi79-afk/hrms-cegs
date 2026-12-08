/**
 * Isomorphic employee presence/leave status helpers (client + server safe).
 */

export function isWorkedAttendanceForDay(attRecord) {
  if (!attRecord) return false;
  const st = String(attRecord.status || '').toLowerCase();
  if (!['present', 'late', 'half_day'].includes(st)) return false;
  const src = String(attRecord.source || 'clock').toLowerCase();
  const hasIn = Boolean(attRecord.in || attRecord.check_in_time);
  return !(src === 'sheet' && !hasIn);
}

export function isApprovedLeaveCoveringDate(leaveRecord, isoDate) {
  if (!leaveRecord || !isoDate) return false;
  if (String(leaveRecord.status || '').toLowerCase() !== 'approved') return false;
  const start = String(leaveRecord.start_date || leaveRecord.start || '').slice(0, 10);
  const end = String(leaveRecord.end_date || leaveRecord.end || '').slice(0, 10);
  if (!start || !end) return false;
  return isoDate >= start && isoDate <= end;
}

/**
 * Resolves the true operational status ("active", "on_leave", "inactive") so
 * expired leaves or employees present/clocked-in today never remain stuck as "on_leave".
 */
export function resolveEffectiveUserStatus(
  rawStatus,
  { isPresentToday = false, hasApprovedLeaveToday = false } = {}
) {
  const s = String(rawStatus || 'active').trim().toLowerCase();
  if (s === 'inactive') return 'inactive';
  if (isPresentToday) return 'active';
  if (s === 'on_leave') {
    return hasApprovedLeaveToday ? 'on_leave' : 'active';
  }
  return s || 'active';
}

export function formatUserStatusLabel(status) {
  const raw = String(status || '').trim();
  if (!raw) return '';
  return raw.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
