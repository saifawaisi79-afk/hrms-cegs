/**
 * Attendance & break policy — late warnings, lunch windows, payroll penalties.
 * Clock comparisons use Asia/Kolkata so Vercel UTC does not skew late checks.
 */

import { formatInOfficeTz } from '@/lib/ist-time';

export const LUNCH_START_HOUR = 15;
export const LUNCH_START_MIN = 0;
export const EMPLOYEE_LUNCH_MINS = 30;
export const HR_LUNCH_MINS = 60;
/** Late clock-in + late lunch return warnings combined per half-day cut */
export const WARNINGS_PER_HALF_DAY = 2;
export const DEFAULT_LOGIN_TIME = '10:00';
/** Per-employee login start overrides (used when login_time is not stored yet). */
export const SPECIAL_LOGIN_TIMES = {
  'raheel@careerexpertglobalsolution.com': '11:00',
};

export function parseHm(hm) {
  const parts = String(hm || DEFAULT_LOGIN_TIME).split(':').map((n) => parseInt(n, 10));
  return {
    h: Number.isFinite(parts[0]) ? parts[0] : 10,
    m: Number.isFinite(parts[1]) ? parts[1] : 0,
  };
}

export function formatTime12FromHm(hm) {
  const { h, m } = parseHm(hm);
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm}`;
}

/** Official login start HH:mm — stored field, then special email map, then 10:00. */
export function resolveLoginTime(user) {
  const email = String(user?.email || '').toLowerCase().trim();
  const stored = String(user?.login_time || user?.loginTime || '').trim().slice(0, 5);
  const special = SPECIAL_LOGIN_TIMES[email];
  // Known special staff (e.g. Raheel @ 11:00): ignore schema default 10:00
  if (special) {
    if (stored && stored !== DEFAULT_LOGIN_TIME) return stored;
    return special;
  }
  return stored || DEFAULT_LOGIN_TIME;
}

export function getLateClockDeadline(user, settings) {
  const grace = Number(settings?.hours?.grace) || 15;
  let startH;
  let startM;
  if (user) {
    const parsed = parseHm(resolveLoginTime(user));
    startH = parsed.h;
    startM = parsed.m;
  } else if (settings?.hours?.start) {
    const parsed = parseHm(settings.hours.start);
    startH = parsed.h;
    startM = parsed.m;
  } else {
    startH = 10;
    startM = 0;
  }
  const deadlineTotal = startH * 60 + startM + grace;
  return {
    startH,
    startM,
    grace,
    deadlineH: Math.floor(deadlineTotal / 60) % 24,
    deadlineMin: deadlineTotal % 60,
    deadlineLabel: formatTime12FromHm(
      `${Math.floor(deadlineTotal / 60) % 24}:${String(deadlineTotal % 60).padStart(2, '0')}`
    ),
    startLabel: formatTime12FromHm(`${startH}:${String(startM).padStart(2, '0')}`),
  };
}

export function isHrOrSuperAdmin(user) {
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'super_admin') return true;
  const title = String(user.title || user.designation || '').toLowerCase();
  return title.includes('hr manager') || title.includes('hr ');
}

export function getLunchAllowedMinutes(user) {
  return isHrOrSuperAdmin(user) ? HR_LUNCH_MINS : EMPLOYEE_LUNCH_MINS;
}

/** Employee lunch window 3:00–3:30 PM; HR 3:00–4:00 PM */
export function getLunchWindowEnd(user) {
  const mins = getLunchAllowedMinutes(user);
  const end = new Date();
  end.setHours(LUNCH_START_HOUR, LUNCH_START_MIN + mins, 0, 0);
  return end;
}

export function getLunchWindowLabel(user) {
  const mins = getLunchAllowedMinutes(user);
  if (mins === 60) return '3:00 PM – 4:00 PM';
  return '3:00 PM – 3:30 PM';
}

/** Late if strictly after login start + grace (exact to the second, e.g. 10:15:01+ is late). */
export function isLateClockIn(now = new Date(), settings, user) {
  const { deadlineH, deadlineMin } = getLateClockDeadline(user, settings);
  const { hour: curH, minute: curM, second: curS = 0 } = formatInOfficeTz(now);
  const deadlineSecs = deadlineH * 3600 + deadlineMin * 60;
  const curSecs = curH * 3600 + curM * 60 + (Number.isFinite(curS) ? curS : 0);
  return curSecs > deadlineSecs;
}

/** Check whether an HH:mm[:ss] IST punch string is strictly after login start + grace. */
export function isTimeStringLate(timeStr, settings, user) {
  const m = String(timeStr || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return false;
  const { deadlineH, deadlineMin } = getLateClockDeadline(user, settings);
  const curSecs = parseInt(m[1], 10) * 3600 + parseInt(m[2], 10) * 60 + parseInt(m[3] || '0', 10);
  const deadlineSecs = deadlineH * 3600 + deadlineMin * 60;
  return curSecs > deadlineSecs;
}

export function monthYearFromDate(d = new Date()) {
  const office = formatInOfficeTz(d);
  const [year, month] = office.date.split('-').map((n) => parseInt(n, 10));
  return { month, year };
}

export function countMonthlyAttendanceWarnings(warnings, uid, month, year) {
  return (warnings || []).filter(
    (w) =>
      String(w.uid || w.user_id) === String(uid) &&
      Number(w.month) === Number(month) &&
      Number(w.year) === Number(year) &&
      (w.type === 'late_clock_in' || w.type === 'late_lunch_return')
  ).length;
}

export function countMonthlyEarlyLogoutWarnings(warnings, uid, month, year) {
  return (warnings || []).filter(
    (w) =>
      String(w.uid || w.user_id) === String(uid) &&
      Number(w.month) === Number(month) &&
      Number(w.year) === Number(year) &&
      w.type === 'early_clock_out'
  ).length;
}

export const FREE_WARNINGS_PER_MISTAKE = 2;
export const FREE_WARNINGS_PER_MONTH = 2; // backwards compatibility

/**
 * Company Deduction Policy:
 * For EVERY mistake category (fails to score 40%, late lunch, late attendance, early logout, etc.):
 * The first 2 occurrences/warnings have NO deduction (₹0 cut).
 * From the 3rd occurrence onward, deductions start at 1 half-day cut per breach.
 */
export function halfDaysFromMistakeCount(count) {
  const n = Number(count) || 0;
  if (n <= FREE_WARNINGS_PER_MISTAKE) return 0;
  return n - FREE_WARNINGS_PER_MISTAKE;
}

export function halfDaysFromTotalWarnings(totalCount) {
  return halfDaysFromMistakeCount(totalCount);
}

export function halfDaysFromWarnings(warningCount) {
  return halfDaysFromMistakeCount(warningCount);
}

/** First 2 early logouts (<9h) are warnings; from 3rd warning onward, each marks a half-day absent deduction */
export function halfDaysFromEarlyLogouts(earlyCount) {
  return halfDaysFromMistakeCount(earlyCount);
}

export function calcTotalHalfDaysCut(lateWarningCount, earlyWarningCount) {
  return halfDaysFromMistakeCount(lateWarningCount) + halfDaysFromMistakeCount(earlyWarningCount);
}

export function calcCombinedAttendancePenalty(basicSalary, lateWarningCount, earlyWarningCount) {
  const basic = Number(basicSalary) || 0;
  if (!basic) return 0;
  const totalHalfDays = calcTotalHalfDaysCut(lateWarningCount, earlyWarningCount);
  if (!totalHalfDays) return 0;
  const dailyRate = basic / 30;
  return Math.round(totalHalfDays * (dailyRate / 2));
}

export function calcHalfDayPenalty(basicSalary, warningCount) {
  const basic = Number(basicSalary) || 0;
  if (!basic || Number(warningCount) <= FREE_WARNINGS_PER_MONTH) return 0;
  const dailyRate = basic / 30;
  const halfDays = halfDaysFromWarnings(warningCount);
  return Math.round(halfDays * (dailyRate / 2));
}

/** Minutes until 2:50 PM lunch heads-up (10 min before 3:00 PM window). */
export function minutesUntilLunchHeadsUp(now = new Date()) {
  const target = new Date(now);
  target.setHours(14, 50, 0, 0);
  return (target.getTime() - now.getTime()) / 60000;
}

export function isLunchHeadsUpTime(now = new Date()) {
  const h = now.getHours();
  const m = now.getMinutes();
  return h === 14 && m >= 50;
}

export function isLateLunchReturn(user, endTime = new Date(), durationSecs, allowedMinutes) {
  const exceeded = durationSecs > allowedMinutes * 60;
  const windowEnd = getLunchWindowEnd(user);
  const lateByClock = endTime.getTime() > windowEnd.getTime();
  return exceeded || lateByClock;
}

/**
 * Required shift duration:
 * - Saturday: 6 hours
 * - Monday through Friday: 9 hours
 */
export function getRequiredShiftHours(date = new Date()) {
  let day;
  if (typeof date === 'string') {
    const parts = date.slice(0, 10).split('-').map(Number);
    if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
      day = new Date(parts[0], parts[1] - 1, parts[2]).getDay();
    } else {
      day = new Date(date).getDay();
    }
  } else {
    day = date.getDay();
  }
  return day === 6 ? 6 : 9;
}

export const BELOW_40_WARNING_TYPES = ['below_40_percent', 'performance_below_40', 'clause40'];

export function isBelow40WarningType(type) {
  return BELOW_40_WARNING_TYPES.includes(String(type || '').trim());
}

/**
 * From December 2026 onward, <40% daily target breaches do NOT count as payroll
 * breaches or deduct salary on All Staff Payroll / Payslips (shown only as
 * motivational target reminders on the employee's personal payroll page).
 */
export function isBelow40PayrollDeductible(month, year) {
  const y = Number(year);
  const m = Number(month);
  if (!y || !m) return false;
  return y < 2026 || (y === 2026 && m < 12);
}

export function getEmployeeMonthlyDeductionBreakdown(warnings, userId, month, year, basicSalary) {
  const uidStr = String(userId || '');
  const m = Number(month);
  const y = Number(year);
  const basic = Number(basicSalary) || 0;
  const halfDayRate = Math.round((basic / 30) / 2);
  const includeBelow40InPayroll = isBelow40PayrollDeductible(m, y);

  const userWarnings = (warnings || []).filter((w) => {
    const wUid = String(w.uid || w.user_id || '');
    return wUid === uidStr && Number(w.month) === m && Number(w.year) === y;
  });

  userWarnings.sort((a, b) => {
    const dateCmp = String(a.date || '').localeCompare(String(b.date || ''));
    if (dateCmp !== 0) return dateCmp;
    return String(a.at || a.createdAt || '').localeCompare(String(b.at || b.createdAt || ''));
  });

  const payrollWarnings = includeBelow40InPayroll
    ? userWarnings
    : userWarnings.filter((w) => !isBelow40WarningType(w.type));

  const performanceOnlyWarnings = includeBelow40InPayroll
    ? []
    : userWarnings.filter((w) => isBelow40WarningType(w.type));

  const categoryCounts = {};
  let totalDeduction = 0;
  let totalHalfDaysCut = 0;
  let totalFreeWarnings = 0;

  const items = payrollWarnings.map((w, idx) => {
    const rawType = String(w.type || 'other');
    const typeKey = isBelow40WarningType(rawType) ? 'below_40_percent' : rawType;
    categoryCounts[typeKey] = (categoryCounts[typeKey] || 0) + 1;
    const countForThisMistake = categoryCounts[typeKey];

    // Independent 2-warning policy per mistake category
    const isDeducted = countForThisMistake >= 3;
    const deduction = isDeducted ? halfDayRate : 0;
    if (isDeducted) {
      totalHalfDaysCut += 1;
      totalDeduction += deduction;
    } else {
      totalFreeWarnings += 1;
    }

    let typeLabel = 'Attendance Breach';
    let typeColor = '#EF4444';
    let typeBg = '#FEE2E2';
    if (w.type === 'late_clock_in') {
      typeLabel = 'Late Attendance';
      typeColor = '#D97706';
      typeBg = '#FEF3C7';
    } else if (w.type === 'late_lunch_return') {
      typeLabel = 'Late Lunch';
      typeColor = '#EA580C';
      typeBg = '#FFEDD5';
    } else if (w.type === 'early_clock_out') {
      typeLabel = 'Early Logout';
      typeColor = '#DC2626';
      typeBg = '#FEE2E2';
    } else if (isBelow40WarningType(w.type)) {
      typeLabel = '<40% Performance';
      typeColor = '#9333EA';
      typeBg = '#F3E8FF';
    }

    return {
      index: idx + 1,
      warningNum: idx + 1,
      overallWarningNum: idx + 1,
      mistakeCategoryCount: countForThisMistake,
      date: w.date,
      type: w.type,
      typeLabel,
      typeColor,
      typeBg,
      note: w.note || (w.type === 'late_clock_in' ? 'Late morning clock-in' : w.type === 'late_lunch_return' ? 'Lunch break exceeded allowed window' : w.type === 'early_clock_out' ? 'Shift ended before required hours' : 'Failed to score 40% daily target'),
      isDeducted,
      halfDaysCut: isDeducted ? 1 : 0,
      deductionAmount: deduction,
      statusLabel: isDeducted 
        ? `${typeLabel} #${countForThisMistake} · Half-Day Cut (-₹${halfDayRate.toLocaleString()})`
        : `${typeLabel} Warning ${countForThisMistake} of 2 · Grace (₹0 cut)`
    };
  });

  const performanceNotices = performanceOnlyWarnings.map((w, idx) => ({
    index: idx + 1,
    warningNum: idx + 1,
    overallWarningNum: idx + 1,
    mistakeCategoryCount: idx + 1,
    date: w.date,
    type: w.type,
    typeLabel: '<40% Target Breach',
    typeColor: '#7E22CE',
    typeBg: '#F3E8FF',
    note: w.note || 'Failed to score 40% daily target',
    isDeducted: false,
    halfDaysCut: 0,
    deductionAmount: 0,
    statusLabel: `Target Alert #${idx + 1} · Performance Tracker (No ₹ Cut)`,
  }));

  return {
    totalWarnings: items.length,
    freeWarnings: totalFreeWarnings,
    penaltyWarnings: totalHalfDaysCut,
    halfDaysCut: totalHalfDaysCut,
    halfDayRate,
    totalDeduction,
    categoryCounts,
    items,
    performanceNotices,
    performanceNoticesCount: performanceNotices.length,
  };
}

export function hasCompanyVisitOnRecord(att) {
  if (!att || typeof att !== 'object') return false;
  if (att.visit_status === 'company_visit') return true;
  if (att.company_visit_out_time) return true;
  if (Array.isArray(att.visit_logs) && att.visit_logs.some((l) => l?.action === 'company_visit')) {
    return true;
  }
  return false;
}
