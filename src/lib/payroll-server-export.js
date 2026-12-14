import connectDB from '@/lib/db';
import User from '@/lib/models/User';
import Payroll from '@/lib/models/Payroll';
import AttendanceWarning from '@/lib/models/AttendanceWarning';
import Leave from '@/lib/models/Leave';
import Attendance from '@/lib/models/Attendance';
import Department from '@/lib/models/Department';
import { getEmployeeMonthlyDeductionBreakdown } from '@/lib/attendance-policy';
import { getEmployeeMonthlyLeaveBreakdown } from '@/lib/leave-policy';
import { buildPayrollExportData } from '@/lib/payroll-export';

/**
 * Loads authoritative payroll slips, live deduction/leave breakdowns, and staff
 * bank details from MongoDB for Super Admin exports (PDF / audit).
 */
export async function loadAuthoritativePayrollExportData({ month, year, search = '', userIds = null }) {
  await connectDB();

  const numMonth = parseInt(String(month), 10);
  const numYear = parseInt(String(year), 10);
  const monthStr = String(numMonth).padStart(2, '0');
  const startStr = `${numYear}-${monthStr}-01`;
  const endStr = `${numYear}-${monthStr}-31`;

  // Ensure Department schema is registered before populate
  void Department;

  const [allUsers, savedSlips, monthWarnings, approvedLeaves, monthAttendance] = await Promise.all([
    User.find({})
      .select(
        'name employee_id designation department_id status basic_salary salary allowances joining_date bank_name account_number ifsc_code'
      )
      .populate({ path: 'department_id', select: 'name' })
      .sort({ employee_id: 1, name: 1 })
      .lean(),
    Payroll.find({ month: numMonth, year: numYear }).lean(),
    AttendanceWarning.find({ month: numMonth, year: numYear }).lean(),
    Leave.find({ status: 'approved' }).lean(),
    Attendance.find({ date: { $gte: startStr, $lte: endStr } })
      .select('user_id date status check_in_time source note')
      .lean(),
  ]);

  const normWarnings = monthWarnings.map((w) => ({
    ...w,
    uid: String(w.user_id?._id || w.user_id || ''),
  }));
  const normLeaves = approvedLeaves.map((l) => ({
    ...l,
    uid: String(l.user_id?._id || l.user_id || ''),
  }));
  const normAttendance = monthAttendance.map((a) => ({
    ...a,
    uid: String(a.user_id?._id || a.user_id || ''),
  }));

  const slipByUid = new Map();
  for (const s of savedSlips) {
    const suid = String(s.user_id?._id || s.user_id || '');
    if (suid) slipByUid.set(suid, s);
  }

  const activeStaff = allUsers.filter(
    (u) => ['active', 'on_leave'].includes(u.status) || !u.status
  );
  const seenUids = new Set();
  const records = [];

  const buildRecordForEmployee = (emp, saved) => {
    const uid = String(emp._id);
    const basic = Number(emp.basic_salary ?? emp.salary ?? saved?.basic_salary) || 0;
    const allowances = Math.max(0, Number(emp.allowances ?? saved?.allowances) || 0);
    const overtime = Number(saved?.overtime) || 0;
    const bonus = Number(saved?.bonus) || 0;

    const b = getEmployeeMonthlyDeductionBreakdown(normWarnings, uid, numMonth, numYear, basic);
    const lb = getEmployeeMonthlyLeaveBreakdown(
      normLeaves,
      uid,
      numMonth,
      numYear,
      basic,
      normAttendance,
      emp.joining_date
    );

    if (saved) {
      const hasLiveWarnings =
        b.totalWarnings > 0 ||
        (b.performanceNoticesCount || 0) > 0 ||
        Number(saved.attendance_warnings ?? 0) > 0;
      const savedLeaveDed = Number(saved.leave_deduction ?? 0);
      const attendancePenalty = hasLiveWarnings
        ? b.totalDeduction
        : Math.max(0, (Number(saved.deductions) || 0) - savedLeaveDed);
      const hasLiveOffData = normLeaves.length > 0 || normAttendance.length > 0;
      const leaveDeduction = hasLiveOffData ? lb.totalDeduction : savedLeaveDed;
      const deductions = attendancePenalty + leaveDeduction;
      const net = basic + allowances + overtime + bonus - deductions;

      return {
        ...saved,
        uid,
        user_id: uid,
        month: numMonth,
        year: numYear,
        emp,
        basic,
        allowances,
        overtime,
        bonus,
        attendancePenalty,
        leaveDeduction,
        deductions,
        net,
        status: saved.status || 'processed',
      };
    }

    const attendancePenalty = b.totalDeduction;
    const leaveDeduction = lb.totalDeduction;
    const deductions = attendancePenalty + leaveDeduction;
    const net = basic + allowances - deductions;

    return {
      uid,
      user_id: uid,
      month: numMonth,
      year: numYear,
      emp,
      basic,
      allowances,
      overtime: 0,
      bonus: 0,
      attendancePenalty,
      leaveDeduction,
      deductions,
      net,
      status: 'draft',
    };
  };

  for (const emp of activeStaff) {
    const uid = String(emp._id);
    seenUids.add(uid);
    records.push(buildRecordForEmployee(emp, slipByUid.get(uid) || null));
  }

  const userById = new Map(allUsers.map((u) => [String(u._id), u]));
  for (const saved of savedSlips) {
    const suid = String(saved.user_id?._id || saved.user_id || '');
    if (!suid || seenUids.has(suid)) continue;
    const pastEmp = userById.get(suid);
    if (!pastEmp) continue;
    seenUids.add(suid);
    records.push(buildRecordForEmployee(pastEmp, saved));
  }

  let filtered = records;
  if (Array.isArray(userIds)) {
    const orderMap = new Map(userIds.map((id, idx) => [String(id), idx]));
    filtered = records
      .filter((r) => orderMap.has(String(r.uid)))
      .sort((a, b) => (orderMap.get(String(a.uid)) ?? 0) - (orderMap.get(String(b.uid)) ?? 0));
  } else if (search && String(search).trim()) {
    const q = String(search).trim().toLowerCase();
    filtered = records.filter((r) => {
      const name = String(r.emp?.name || '').toLowerCase();
      const eid = String(r.emp?.employee_id || '').toLowerCase();
      return name.includes(q) || eid.includes(q);
    });
  }

  return buildPayrollExportData(filtered, allUsers, {
    month: numMonth,
    year: numYear,
    search,
  });
}
