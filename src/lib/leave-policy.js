/**
 * Leave policy (strict monthly paid allowance, no carry-forward):
 * - Every employee gets 2 paid leave days per calendar month.
 * - From the 3rd leave day in that calendar month onward, leave is Unpaid (full-day salary deduction).
 * - Annual reference caps: 12 Casual + 12 Sick = 24 / year.
 * - Sundays are office holidays and excluded from working leave-day counts.
 */

export const PAID_LEAVES_PER_MONTH = 2;
export const CASUAL_ANNUAL = 12;
export const SICK_ANNUAL = 12;
export const ANNUAL_TOTAL = CASUAL_ANNUAL + SICK_ANNUAL; // 24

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

/**
 * Evaluate paid vs unpaid allocation chronologically per calendar month
 * with NO carry-forward across months (strictly 2 paid days / calendar month).
 */
export function evaluateUserLeaveAllocations(leaves, userId, options = {}) {
  const uidStr = String(userId || '');
  const allowedStatuses = new Set(
    (options.statuses || ['approved', 'pending']).map((s) => String(s).toLowerCase())
  );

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
      const yr = d.slice(0, 4);
      const monthSlot = (usedInMonth[ym] || 0) + 1;
      usedInMonth[ym] = monthSlot;

      const yearTypeKey = `${yr}:${kind}`;
      const usedType = typedPaidInYear[yearTypeKey] || 0;
      const withinMonthlyQuota = monthSlot <= PAID_LEAVES_PER_MONTH;
      const withinAnnualTypeCap = usedType < typeCap;
      const isPaid = withinMonthlyQuota && withinAnnualTypeCap;

      if (isPaid) {
        paidDays += 1;
        typedPaidInYear[yearTypeKey] = usedType + 1;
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

  return { byLeaveId, byMonth, usedInMonth, typedPaidInYear };
}

/**
 * Preview/allocate paid vs unpaid days for a prospective or newly submitted leave request,
 * taking its target month(s) and existing approved/pending leaves into account.
 */
export function allocateLeaveRequestForUser(leaves, userId, start, end, leaveType = 'casual') {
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
 * Monthly approved unpaid leave breakdown for payroll & payslip deduction calculations.
 * Policy: First 2 approved leave days in each calendar month are Paid (₹0 cut).
 * From the 3rd leave day onward in that month, each day incurs a full-day deduction (basic / 30).
 */
export function getEmployeeMonthlyLeaveBreakdown(leaves, userId, month, year, basicSalary) {
  const m = Number(month);
  const y = Number(year);
  const ym = `${y}-${String(m).padStart(2, '0')}`;
  const basic = Number(basicSalary) || 0;
  const dailyRate = basic > 0 ? Math.round(basic / 30) : 0;

  const evalRes = evaluateUserLeaveAllocations(leaves, userId, {
    statuses: ['approved'],
  });
  const monthDays = (evalRes.byMonth[ym] || []).slice().sort((a, b) => a.date.localeCompare(b.date));

  let paidLeaveDays = 0;
  let unpaidLeaveDays = 0;
  let totalDeduction = 0;

  const items = monthDays.map((d, idx) => {
    const deductionAmount = d.isUnpaid ? dailyRate : 0;
    if (d.isUnpaid) {
      unpaidLeaveDays += 1;
      totalDeduction += deductionAmount;
    } else {
      paidLeaveDays += 1;
    }

    const kindLabel = d.kind === 'sick' ? 'Sick Leave' : 'Casual Leave';
    const noteText = d.reason
      ? `${kindLabel}: ${d.reason}`
      : `Approved ${kindLabel}`;

    return {
      index: idx + 1,
      leaveId: d.leaveId,
      date: d.date,
      leaveType: d.leaveType,
      kindLabel,
      monthLeaveNum: d.monthLeaveNum,
      isUnpaid: d.isUnpaid,
      note: noteText,
      statusLabel: d.isUnpaid
        ? `Unpaid Leave (#${d.monthLeaveNum} in month — Full Day Cut)`
        : `Paid Leave (${d.monthLeaveNum} of ${PAID_LEAVES_PER_MONTH} · ₹0)`,
      deductionAmount,
    };
  });

  return {
    month: m,
    year: y,
    ym,
    basic,
    dailyRate,
    paidQuota: PAID_LEAVES_PER_MONTH,
    totalApprovedDays: monthDays.length,
    paidLeaveDays,
    unpaidLeaveDays,
    freePaidUsed: Math.min(paidLeaveDays, PAID_LEAVES_PER_MONTH),
    totalDeduction,
    items,
  };
}

/**
 * Current calendar-month leave balance (strictly 2 paid days/month, no carry-forward).
 */
export function calcLeaveBalance(leaves, userIdOrJoining, maybeAsOf, _joiningDate) {
  let userId = userIdOrJoining;
  let asOf = maybeAsOf instanceof Date ? maybeAsOf : new Date();
  if (
    typeof userIdOrJoining === 'string' &&
    /^\d{4}-\d{2}-\d{2}/.test(userIdOrJoining) &&
    !(maybeAsOf instanceof Date)
  ) {
    userId = '';
    asOf = new Date();
  }
  if (typeof maybeAsOf === 'string' && /^\d{4}-\d{2}/.test(maybeAsOf)) {
    const dt = parseIsoDateUtc(maybeAsOf.length === 7 ? `${maybeAsOf}-01` : maybeAsOf);
    if (dt) asOf = dt;
  }

  const uidStr = String(userId || '');
  const y = asOf.getFullYear();
  const ym = `${y}-${String(asOf.getMonth() + 1).padStart(2, '0')}`;
  const yearPrefix = `${y}-`;

  const evalRes = evaluateUserLeaveAllocations(leaves, uidStr, {
    statuses: ['approved', 'pending'],
  });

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
      }
    }
  }

  const casualRemaining = Math.max(0, CASUAL_ANNUAL - casualUsed - casualPending);
  const sickRemaining = Math.max(0, SICK_ANNUAL - sickUsed - sickPending);
  const thisMonthPool = PAID_LEAVES_PER_MONTH;
  const availableInMonth = Math.max(0, thisMonthPool - thisMonthPaidUsed);
  const available = Math.min(availableInMonth, casualRemaining + sickRemaining);

  return {
    paidPerMonth: PAID_LEAVES_PER_MONTH,
    casualAnnual: CASUAL_ANNUAL,
    sickAnnual: SICK_ANNUAL,
    annualTotal: ANNUAL_TOTAL,
    monthsAccrued: 1,
    accrued: thisMonthPool,
    paidUsed,
    unpaidUsed,
    pendingPaid,
    pendingUnpaid,
    available,
    carryIn: 0,
    thisMonthPool,
    thisMonthPaidUsed,
    thisMonthUnpaidUsed,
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
