/**
 * Leave & monthly absence quota policy:
 * - Strictly 2 paid leave/off days per calendar month during 2026 (NO carry-forward in 2026).
 * - Carry-forward starts in 2027 (CARRY_FORWARD_START_YEAR) with the new calendar year & fresh leave counts
 *   (24/year = 12 Casual + 12 Sick, 2 paid/month carrying forward only within that calendar year).
 * - From Nov 2026 onward, both Approved Leaves and Unexcused Attendance Absences count against the
 *   employee's monthly 2 paid leave days; from the 3rd leave/absent day onward in a month, every excess
 *   day incurs a full-day salary deduction (basic / 30).
 * - Sundays are office holidays and excluded from working leave-day counts.
 */

export const PAID_LEAVES_PER_MONTH = 2;
export const CASUAL_ANNUAL = 12;
export const SICK_ANNUAL = 12;
export const ANNUAL_TOTAL = CASUAL_ANNUAL + SICK_ANNUAL; // 24
export const CARRY_FORWARD_START_YEAR = 2027;
export const ABSENT_COUNTED_FROM_YM = '2026-11';

export function hasCarryForwardForYear(year) {
  return Number(year) >= CARRY_FORWARD_START_YEAR;
}

function parseIsoDateUtc(value) {
  const s = String(value || '').trim().slice(0, 10);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = parseInt(m[1], 10);
  const mo = parseInt(m[2], 10);
  const d = parseInt(m[3], 10);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (Number.isNaN(dt.getTime())) return null;
  return dt;
}

function toUtcIsoDate(dt) {
  return dt.toISOString().slice(0, 10);
}

/** Enumerate Mon-Sat working dates (YYYY-MM-DD) covered by [start, end]. */
export function enumerateLeaveWorkingDates(start, end) {
  const s = parseIsoDateUtc(start);
  const e = parseIsoDateUtc(end);
  if (!s || !e || e < s) return [];
  const dates = [];
  const cursor = new Date(s.getTime());
  let guard = 0;
  while (cursor <= e && guard < 400) {
    if (cursor.getUTCDay() !== 0) {
      dates.push(toUtcIsoDate(cursor));
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    guard += 1;
  }
  return dates;
}

export function countLeaveDays(start, end) {
  return enumerateLeaveWorkingDates(start, end).length;
}

function normalizeType(type) {
  const t = String(type || '').toLowerCase();
  if (t === 'sick' || t === 'vacation' || t === 'medical') return 'sick';
  return 'casual';
}

function normalizeLeaveRecord(l, fallbackUid) {
  const uid = l?.uid || l?.user_id?._id || l?.user_id || fallbackUid || '';
  const start = String(l?.start || l?.start_date || '').slice(0, 10);
  const end = String(l?.end || l?.end_date || start).slice(0, 10);
  return {
    ...l,
    id: String(l?.id || l?._id || `${uid}_${start}_${end}`),
    uid: String(uid),
    type: l?.type || l?.leave_type || 'casual',
    start,
    end,
    applied: String(l?.applied || l?.applied_date || start).slice(0, 10),
    status: String(l?.status || 'pending').toLowerCase(),
    reason: l?.reason || '',
  };
}

function monthsElapsedInCarryYear(year, month, joiningDate) {
  const y = Number(year);
  const m = Number(month);
  let startMonth = 1;
  if (joiningDate) {
    const j = new Date(joiningDate);
    if (!Number.isNaN(j.getTime())) {
      const jy = j.getFullYear();
      const jm = j.getMonth() + 1;
      if (jy > y) return 0;
      if (jy === y) startMonth = Math.max(1, jm);
    }
  }
  return Math.max(0, m - startMonth + 1);
}

/**
 * Evaluate paid vs unpaid allocation chronologically.
 * - For years < 2027: strictly 2 paid days / calendar month, NO carry-forward across months.
 * - For years >= 2027: 2 paid days / month with carry-forward within that calendar year (max 24 / year).
 */
export function evaluateUserLeaveAllocations(leaves, userId, options = {}) {
  const uidStr = String(userId || '');
  const allowedStatuses = new Set(
    (options.statuses || ['approved', 'pending']).map((s) => String(s).toLowerCase())
  );
  const joiningDate = options.joiningDate || null;

  const mine = (leaves || [])
    .map((l) => normalizeLeaveRecord(l, uidStr))
    .filter((l) => (!uidStr || l.uid === uidStr) && allowedStatuses.has(l.status));

  mine.sort((a, b) => {
    const startCmp = a.start.localeCompare(b.start);
    if (startCmp !== 0) return startCmp;
    const appCmp = a.applied.localeCompare(b.applied);
    if (appCmp !== 0) return appCmp;
    return a.id.localeCompare(b.id);
  });

  const usedInMonth = {};
  const paidInYear = {};
  const typedPaidInYear = {};
  const seenDates = new Set();
  const byLeaveId = new Map();
  const byMonth = {};

  for (const l of mine) {
    const dates = enumerateLeaveWorkingDates(l.start, l.end);
    let paidDays = 0;
    let unpaidDays = 0;
    const dayItems = [];
    const kind = normalizeType(l.type);
    const typeCap = kind === 'sick' ? SICK_ANNUAL : CASUAL_ANNUAL;

    for (const d of dates) {
      if (seenDates.has(d)) continue;
      seenDates.add(d);

      const ym = d.slice(0, 7);
      const yrNum = parseInt(d.slice(0, 4), 10);
      const moNum = parseInt(d.slice(5, 7), 10);
      const yr = String(yrNum);
      const monthSlot = (usedInMonth[ym] || 0) + 1;
      usedInMonth[ym] = monthSlot;

      const yearTypeKey = `${yr}:${kind}`;
      const usedType = typedPaidInYear[yearTypeKey] || 0;
      const usedYearTotal = paidInYear[yr] || 0;

      let withinMonthlyQuota;
      if (hasCarryForwardForYear(yrNum)) {
        const accruedByNow = Math.min(
          monthsElapsedInCarryYear(yrNum, moNum, joiningDate) * PAID_LEAVES_PER_MONTH,
          ANNUAL_TOTAL
        );
        withinMonthlyQuota = usedYearTotal < accruedByNow;
      } else {
        withinMonthlyQuota = monthSlot <= PAID_LEAVES_PER_MONTH;
      }

      const withinAnnualTypeCap = usedType < typeCap;
      const isPaid = withinMonthlyQuota && withinAnnualTypeCap;

      if (isPaid) {
        paidDays += 1;
        typedPaidInYear[yearTypeKey] = usedType + 1;
        paidInYear[yr] = usedYearTotal + 1;
      } else {
        unpaidDays += 1;
      }

      const item = {
        date: d,
        ym,
        leaveId: l.id,
        leaveType: l.type,
        kind,
        status: l.status,
        reason: l.reason || '',
        monthLeaveNum: monthSlot,
        isUnpaid: !isPaid,
        blockedByTypeCap: withinMonthlyQuota && !withinAnnualTypeCap,
      };
      dayItems.push(item);
      if (!byMonth[ym]) byMonth[ym] = [];
      byMonth[ym].push(item);
    }

    const totalDays = paidDays + unpaidDays;
    let payType = 'paid';
    if (unpaidDays > 0 && paidDays > 0) payType = 'mixed';
    else if (unpaidDays > 0) payType = 'unpaid';

    byLeaveId.set(l.id, {
      id: l.id,
      paidDays,
      unpaidDays,
      totalDays,
      payType,
      dayItems,
    });
  }

  return { byLeaveId, byMonth, usedInMonth, typedPaidInYear, paidInYear };
}

/**
 * Preview/allocate paid vs unpaid days for a prospective or newly submitted leave request,
 * taking its target month(s) and existing approved/pending leaves into account.
 */
export function allocateLeaveRequestForUser(leaves, userId, start, end, leaveType = 'casual', joiningDate = null) {
  const days = enumerateLeaveWorkingDates(start, end);
  if (days.length === 0) {
    return {
      paidDays: 0,
      unpaidDays: 0,
      totalDays: 0,
      payType: 'paid',
      blockedByTypeCap: false,
      dayItems: [],
    };
  }
  const previewId = '__preview_leave_request__';
  const synthetic = {
    id: previewId,
    uid: String(userId || ''),
    type: leaveType,
    start: String(start).slice(0, 10),
    end: String(end).slice(0, 10),
    applied: '9999-12-31',
    status: 'pending',
    reason: '',
  };
  const filteredExisting = (leaves || []).filter(
    (l) => String(l?.id || l?._id || '') !== previewId
  );
  const res = evaluateUserLeaveAllocations([...filteredExisting, synthetic], userId, {
    statuses: ['approved', 'pending'],
    joiningDate,
  });
  const entry = res.byLeaveId.get(previewId) || {
    paidDays: 0,
    unpaidDays: 0,
    totalDays: days.length,
    payType: 'paid',
    dayItems: [],
  };
  return {
    paidDays: entry.paidDays,
    unpaidDays: entry.unpaidDays,
    totalDays: entry.totalDays,
    payType: entry.payType,
    blockedByTypeCap: entry.dayItems.some((d) => d.blockedByTypeCap),
    dayItems: entry.dayItems,
  };
}

/**
 * Monthly approved leave & attendance absence breakdown for payroll & payslip deductions.
 * - Counts both approved Leave days AND unexcused Attendance 'absent' days (from Nov 2026 onward),
 *   deduplicated by date and skipping any day the employee clocked in or was marked present/override.
 * - First `paidQuota` (2 in 2026; plus intra-year carry-in starting 2027) off days in the month = Paid (₹0).
 * - Every excess leave/absent day beyond the paid quota incurs 1 full-day deduction (Math.round(basic / 30)).
 */
export function getEmployeeMonthlyLeaveBreakdown(
  leaves,
  userId,
  month,
  year,
  basicSalary,
  attendanceRecords = [],
  joiningDate = null
) {
  const m = Number(month);
  const y = Number(year);
  const uidStr = String(userId || '');
  const ym = `${y}-${String(m).padStart(2, '0')}`;
  const basic = Number(basicSalary) || 0;
  const dailyRate = basic > 0 ? Math.round(basic / 30) : 0;

  // Determine paid quota for (m, y): strict 2 in 2026; intra-year carry-forward from 2027 onward
  let paidQuota = PAID_LEAVES_PER_MONTH;
  let carryIn = 0;
  if (hasCarryForwardForYear(y)) {
    const evalPrior = evaluateUserLeaveAllocations(leaves, uidStr, {
      statuses: ['approved'],
      joiningDate,
    });
    let paidBeforeMonth = 0;
    for (const [keyYm, list] of Object.entries(evalPrior.byMonth || {})) {
      if (keyYm.startsWith(`${y}-`) && keyYm < ym) {
        paidBeforeMonth += list.filter((x) => !x.isUnpaid).length;
      }
    }
    const elapsedBefore = Math.max(0, monthsElapsedInCarryYear(y, m, joiningDate) - 1);
    const accruedBefore = Math.min(elapsedBefore * PAID_LEAVES_PER_MONTH, ANNUAL_TOTAL);
    carryIn = Math.max(0, accruedBefore - paidBeforeMonth);
    paidQuota = Math.min(PAID_LEAVES_PER_MONTH + carryIn, Math.max(0, ANNUAL_TOTAL - paidBeforeMonth));
  }

  // Real attendance punches/overrides worked on any date in this month should not double-count as absent/off
  const workedDates = new Set();
  const absentEntriesByDate = new Map();
  for (const a of attendanceRecords || []) {
    const aUid = String(a?.uid || a?.user_id?._id || a?.user_id || '');
    if (uidStr && aUid !== uidStr) continue;
    const dStr = String(a?.date || '').slice(0, 10);
    if (!dStr.startsWith(ym)) continue;
    const st = String(a?.status || '').toLowerCase();
    const src = String(a?.source || 'clock').toLowerCase();
    const hasIn = !!(a?.in || a?.check_in_time);
    if (['present', 'late', 'half_day'].includes(st) && !(src === 'sheet' && !hasIn)) {
      workedDates.add(dStr);
    } else if (ym >= ABSENT_COUNTED_FROM_YM && (st === 'absent' || (src === 'sheet' && !hasIn))) {
      const dt = parseIsoDateUtc(dStr);
      if (dt && dt.getUTCDay() !== 0 && !absentEntriesByDate.has(dStr)) {
        absentEntriesByDate.set(dStr, {
          date: dStr,
          sourceType: 'absent',
          leaveId: `absent-${dStr}`,
          leaveType: 'absent',
          kindLabel: 'Absent (Unapproved)',
          note: a?.note || 'Unapproved absence (no clock-in or approved leave)',
        });
      }
    }
  }

  // Formal approved leaves falling in this month
  const approvedEntriesByDate = new Map();
  const mineApproved = (leaves || [])
    .map((l) => normalizeLeaveRecord(l, uidStr))
    .filter((l) => (!uidStr || l.uid === uidStr) && l.status === 'approved')
    .sort((a, b) => a.start.localeCompare(b.start) || a.applied.localeCompare(b.applied));

  for (const l of mineApproved) {
    const dates = enumerateLeaveWorkingDates(l.start, l.end);
    const kind = normalizeType(l.type);
    const kindLabel = kind === 'sick' ? 'Sick Leave' : 'Casual Leave';
    for (const d of dates) {
      if (!d.startsWith(ym)) continue;
      if (workedDates.has(d)) continue;
      if (!approvedEntriesByDate.has(d)) {
        approvedEntriesByDate.set(d, {
          date: d,
          sourceType: 'leave',
          leaveId: l.id,
          leaveType: l.type,
          kindLabel,
          note: l.reason ? `${kindLabel}: ${l.reason}` : `Approved ${kindLabel}`,
        });
      }
    }
  }

  // Combine unique off dates: approved leave takes precedence over auto-absent for the same date
  const combinedByDate = new Map(approvedEntriesByDate);
  for (const [d, absItem] of absentEntriesByDate) {
    if (workedDates.has(d) || combinedByDate.has(d)) continue;
    combinedByDate.set(d, absItem);
  }

  const sortedDays = [...combinedByDate.values()].sort((a, b) => a.date.localeCompare(b.date));

  let totalApprovedDays = 0;
  let absentDaysCount = 0;
  let paidLeaveDays = 0;
  let unpaidLeaveDays = 0;
  let totalDeduction = 0;

  const items = sortedDays.map((entry, idx) => {
    const monthLeaveNum = idx + 1;
    const isUnpaid = monthLeaveNum > paidQuota;
    const deductionAmount = isUnpaid ? dailyRate : 0;

    if (entry.sourceType === 'leave') totalApprovedDays += 1;
    else absentDaysCount += 1;

    if (isUnpaid) {
      unpaidLeaveDays += 1;
      totalDeduction += deductionAmount;
    } else {
      paidLeaveDays += 1;
    }

    const statusLabel = isUnpaid
      ? `${entry.sourceType === 'absent' ? 'Unpaid Absence' : 'Unpaid Leave'} (#${monthLeaveNum} in month — Full Day Cut)`
      : `${entry.sourceType === 'absent' ? 'Paid Allowance' : 'Paid Leave'} (${monthLeaveNum} of ${paidQuota} · ₹0)`;

    return {
      index: monthLeaveNum,
      leaveId: entry.leaveId,
      date: entry.date,
      sourceType: entry.sourceType,
      leaveType: entry.leaveType,
      kindLabel: entry.kindLabel,
      monthLeaveNum,
      isUnpaid,
      note: entry.note,
      statusLabel,
      deductionAmount,
    };
  });

  return {
    month: m,
    year: y,
    ym,
    basic,
    dailyRate,
    paidQuota,
    carryIn,
    totalApprovedDays,
    absentDaysCount,
    totalOffDays: sortedDays.length,
    paidLeaveDays,
    unpaidLeaveDays,
    freePaidUsed: Math.min(paidLeaveDays, paidQuota),
    totalDeduction,
    items,
  };
}

/**
 * Current calendar-month leave balance.
 * - During 2026: strict 2 paid days / month (carryIn = 0).
 * - Starting 2027: carry-forward enabled within the new calendar year.
 */
export function calcLeaveBalance(
  leaves,
  userIdOrJoining,
  maybeAsOf,
  joiningDateArg,
  attendanceRecords = []
) {
  let userId = userIdOrJoining;
  let asOf = maybeAsOf instanceof Date ? maybeAsOf : new Date();
  let joiningDate = joiningDateArg || null;
  if (
    typeof userIdOrJoining === 'string' &&
    /^\d{4}-\d{2}-\d{2}/.test(userIdOrJoining) &&
    !(maybeAsOf instanceof Date)
  ) {
    joiningDate = userIdOrJoining;
    userId = '';
    asOf = new Date();
  }
  if (typeof maybeAsOf === 'string' && /^\d{4}-\d{2}/.test(maybeAsOf)) {
    const dt = parseIsoDateUtc(maybeAsOf.length === 7 ? `${maybeAsOf}-01` : maybeAsOf);
    if (dt) asOf = dt;
  }

  const uidStr = String(userId || '');
  const y = asOf.getFullYear();
  const m = asOf.getMonth() + 1;
  const ym = `${y}-${String(m).padStart(2, '0')}`;
  const yearPrefix = `${y}-`;

  const evalRes = evaluateUserLeaveAllocations(leaves, uidStr, {
    statuses: ['approved', 'pending'],
    joiningDate,
  });

  // Track attendance 'absent' dates (>= ABSENT_COUNTED_FROM_YM or explicit HR override) excluding worked days & formal leave dates
  const formalDatesSet = new Set();
  const workedDatesSet = new Set();
  const absentDatesMap = new Map();

  for (const [, alloc] of evalRes.byLeaveId) {
    for (const d of alloc.dayItems) {
      formalDatesSet.add(d.date);
    }
  }

  for (const a of attendanceRecords || []) {
    const aUid = String(a?.uid || a?.user_id?._id || a?.user_id || '');
    if (uidStr && aUid !== uidStr) continue;
    const dStr = String(a?.date || '').slice(0, 10);
    if (!dStr || !/^\d{4}-\d{2}-\d{2}$/.test(dStr)) continue;
    const st = String(a?.status || '').toLowerCase();
    const src = String(a?.source || 'clock').toLowerCase();
    const hasIn = !!(a?.in || a?.check_in_time);
    if (['present', 'late', 'half_day'].includes(st) && !(src === 'sheet' && !hasIn)) {
      workedDatesSet.add(dStr);
    } else if (
      (dStr.slice(0, 7) >= ABSENT_COUNTED_FROM_YM && (st === 'absent' || (src === 'sheet' && !hasIn))) ||
      (st === 'absent' && src === 'override')
    ) {
      const dt = parseIsoDateUtc(dStr);
      if (dt && dt.getUTCDay() !== 0 && !absentDatesMap.has(dStr)) {
        absentDatesMap.set(dStr, a);
      }
    }
  }

  const validAbsDatesInYear = [...absentDatesMap.keys()]
    .filter((d) => d.startsWith(yearPrefix) && !workedDatesSet.has(d) && !formalDatesSet.has(d))
    .sort();

  let paidUsed = 0;
  let unpaidUsed = 0;
  let pendingPaid = 0;
  let pendingUnpaid = 0;
  let casualUsed = 0;
  let sickUsed = 0;
  let casualPending = 0;
  let sickPending = 0;
  let thisMonthPaidUsed = 0;
  let thisMonthUnpaidUsed = 0;
  let paidBeforeMonthInYear = 0;
  let thisMonthAbsentCount = 0;
  let yearAbsentCount = validAbsDatesInYear.length;

  for (const [, alloc] of evalRes.byLeaveId) {
    for (const d of alloc.dayItems) {
      if (!d.date.startsWith(yearPrefix)) continue;
      if (d.status === 'pending') {
        if (d.isUnpaid) pendingUnpaid += 1;
        else pendingPaid += 1;
        if (d.kind === 'sick') sickPending += 1;
        else casualPending += 1;
      } else {
        if (d.isUnpaid) unpaidUsed += 1;
        else paidUsed += 1;
        if (d.kind === 'sick') sickUsed += 1;
        else casualUsed += 1;
      }
      if (d.ym === ym) {
        if (d.isUnpaid) thisMonthUnpaidUsed += 1;
        else thisMonthPaidUsed += 1;
      } else if (d.ym < ym && !d.isUnpaid) {
        paidBeforeMonthInYear += 1;
      }
    }
  }

  const casualRemaining = Math.max(0, CASUAL_ANNUAL - casualUsed - casualPending);
  const sickRemaining = Math.max(0, SICK_ANNUAL - sickUsed - sickPending);

  let carryIn = 0;
  let thisMonthPool = PAID_LEAVES_PER_MONTH;
  let monthsAccrued = 1;
  let accrued = PAID_LEAVES_PER_MONTH;

  if (hasCarryForwardForYear(y)) {
    monthsAccrued = monthsElapsedInCarryYear(y, m, joiningDate);
    accrued = Math.min(monthsAccrued * PAID_LEAVES_PER_MONTH, ANNUAL_TOTAL);
    const monthsBefore = Math.max(0, monthsAccrued - 1);
    const accruedBefore = Math.min(monthsBefore * PAID_LEAVES_PER_MONTH, ANNUAL_TOTAL);
    carryIn = Math.max(0, accruedBefore - paidBeforeMonthInYear);
    thisMonthPool = Math.min(PAID_LEAVES_PER_MONTH + carryIn, Math.max(0, ANNUAL_TOTAL - paidBeforeMonthInYear));
  }

  // Factor attendance 'absent' days into this month's paid vs unpaid pool
  for (const dStr of validAbsDatesInYear) {
    const absYm = dStr.slice(0, 7);
    if (absYm !== ym) continue;
    thisMonthAbsentCount += 1;
    if (thisMonthPaidUsed < thisMonthPool) {
      thisMonthPaidUsed += 1;
      paidUsed += 1;
    } else {
      thisMonthUnpaidUsed += 1;
      unpaidUsed += 1;
    }
  }

  const availableInMonth = Math.max(0, thisMonthPool - thisMonthPaidUsed);
  const available = Math.min(availableInMonth, casualRemaining + sickRemaining);

  return {
    paidPerMonth: PAID_LEAVES_PER_MONTH,
    carryForwardEnabled: hasCarryForwardForYear(y),
    carryForwardStartYear: CARRY_FORWARD_START_YEAR,
    casualAnnual: CASUAL_ANNUAL,
    sickAnnual: SICK_ANNUAL,
    annualTotal: ANNUAL_TOTAL,
    monthsAccrued,
    accrued,
    paidUsed,
    unpaidUsed,
    pendingPaid,
    pendingUnpaid,
    available,
    carryIn,
    thisMonthPool,
    thisMonthPaidUsed,
    thisMonthUnpaidUsed,
    thisMonthAbsentCount,
    yearAbsentCount,
    casualUsed,
    sickUsed,
    casualPending,
    sickPending,
    casualRemaining,
    sickRemaining,
    balance: casualRemaining + sickRemaining,
    used: casualUsed + sickUsed,
  };
}

/**
 * Convert Attendance 'absent' records into normalized display entries for Leave Management.
 * Dedupes by user + date, excludes Sundays and dates worked or covered by approved leave,
 * and computes live Paid vs Unpaid badge via getEmployeeMonthlyLeaveBreakdown.
 */
export function buildMarkedAbsenceDisplayRows({
  attendanceRecords = [],
  leaves = [],
  users = [],
  userId = null,
  canViewAll = false,
} = {}) {
  const userMap = new Map();
  for (const u of users || []) {
    const id = String(u?.id || u?._id || '');
    if (id) userMap.set(id, u);
  }

  const workedKeys = new Set();
  const absentByKey = new Map();

  for (const a of attendanceRecords || []) {
    const uid = String(a?.uid || a?.user_id?._id || a?.user_id || '');
    if (!uid) continue;
    if (!canViewAll && userId && uid !== String(userId)) continue;
    const dStr = String(a?.date || '').slice(0, 10);
    if (!dStr || !/^\d{4}-\d{2}-\d{2}$/.test(dStr)) continue;
    const st = String(a?.status || '').toLowerCase();
    const src = String(a?.source || 'clock').toLowerCase();
    const hasIn = !!(a?.in || a?.check_in_time);

    if (['present', 'late', 'half_day'].includes(st) && !(src === 'sheet' && !hasIn)) {
      workedKeys.add(`${uid}|${dStr}`);
    } else if (
      (st === 'absent' && src === 'override') ||
      (dStr.slice(0, 7) >= ABSENT_COUNTED_FROM_YM && (st === 'absent' || (src === 'sheet' && !hasIn)))
    ) {
      const dt = parseIsoDateUtc(dStr);
      if (dt && dt.getUTCDay() !== 0 && !absentByKey.has(`${uid}|${dStr}`)) {
        absentByKey.set(`${uid}|${dStr}`, { uid, date: dStr, record: a });
      }
    }
  }

  // Group approved leave dates per user so approved leave takes precedence on that date
  const approvedDateKeys = new Set();
  for (const l of leaves || []) {
    const norm = normalizeLeaveRecord(l, l?.uid || l?.user_id);
    if (norm.status !== 'approved' || !norm.uid) continue;
    for (const d of enumerateLeaveWorkingDates(norm.start, norm.end)) {
      approvedDateKeys.add(`${norm.uid}|${d}`);
    }
  }

  // Cache monthly leave breakdowns per (uid|YYYY-MM)
  const monthBreakdownCache = new Map();
  const getBreakdownFor = (uid, dStr) => {
    const ym = dStr.slice(0, 7);
    const cacheKey = `${uid}|${ym}`;
    if (monthBreakdownCache.has(cacheKey)) return monthBreakdownCache.get(cacheKey);
    const emp = userMap.get(uid);
    const basic = Number(emp?.basic_salary ?? emp?.salary) || 0;
    const [yrStr, moStr] = ym.split('-');
    const lb = getEmployeeMonthlyLeaveBreakdown(
      leaves,
      uid,
      parseInt(moStr, 10),
      parseInt(yrStr, 10),
      basic,
      attendanceRecords,
      emp?.joining_date || emp?.joined
    );
    monthBreakdownCache.set(cacheKey, lb);
    return lb;
  };

  const rows = [];
  for (const [key, entry] of absentByKey.entries()) {
    if (workedKeys.has(key) || approvedDateKeys.has(key)) continue;
    const { uid, date, record } = entry;
    const emp = userMap.get(uid) || {};
    const lb = getBreakdownFor(uid, date);
    const item = (lb?.items || []).find((i) => i.date === date && i.sourceType === 'absent');
    const isUnpaid = Boolean(item?.isUnpaid);

    rows.push({
      id: `absent-${uid}-${date}`,
      uid,
      isAbsence: true,
      source: String(record?.source || 'override'),
      type: 'absent',
      start: date,
      end: date,
      applied: date,
      status: 'absent',
      payType: isUnpaid ? 'unpaid' : 'paid',
      paidDays: isUnpaid ? 0 : 1,
      unpaidDays: isUnpaid ? 1 : 0,
      totalDays: 1,
      deductionAmount: item?.deductionAmount || 0,
      employee_name: emp?.name || record?.employee_name || '—',
      employee_title: emp?.designation || emp?.title || record?.employee_title || 'Staff',
      avatar_url: emp?.avatar_url || emp?.avatar || record?.avatar_url || null,
      reason:
        record?.note ||
        (String(record?.source || '') === 'override'
          ? `Marked absent on ${date}`
          : `Unapproved absence on ${date} (no clock-in or approved leave)`),
    });
  }

  return rows.sort((a, b) => b.start.localeCompare(a.start) || String(a.employee_name).localeCompare(String(b.employee_name)));
}

export function allocateLeavePay(days, availablePaid, typeRemaining = Infinity) {
  const total = Math.max(0, Number(days) || 0);
  const typeCap = Math.max(0, Number(typeRemaining));
  const avail = Math.max(0, Number(availablePaid) || 0);

  const withinType = Math.min(total, typeCap);
  const beyondType = Math.max(0, total - withinType);

  const paidDays = Math.min(withinType, avail);
  const unpaidDays = Math.max(0, withinType - paidDays) + beyondType;

  let payType = 'paid';
  if (unpaidDays > 0 && paidDays > 0) payType = 'mixed';
  else if (unpaidDays > 0) payType = 'unpaid';

  return {
    paidDays,
    unpaidDays,
    payType,
    totalDays: total,
    blockedByTypeCap: beyondType > 0,
    typeRemaining: typeCap,
  };
}

export function typeRemainingFor(balance, type) {
  const kind = normalizeType(type);
  return kind === 'sick' ? balance.sickRemaining : balance.casualRemaining;
}

export function payTypeLabel(leave) {
  if (!leave) return '—';
  if (leave.payType === 'unpaid') return 'Unpaid';
  if (leave.payType === 'mixed') {
    return `Mixed (${leave.paidDays || 0} paid / ${leave.unpaidDays || 0} unpaid)`;
  }
  return 'Paid';
}
