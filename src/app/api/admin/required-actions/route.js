import { NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import User from '@/lib/models/User';
import Leave from '@/lib/models/Leave';
import Attendance from '@/lib/models/Attendance';
import Candidate from '@/lib/models/Candidate';
import ClientInvoice from '@/lib/models/ClientInvoice';
import Expense from '@/lib/models/Expense';
import Timesheet from '@/lib/models/Timesheet';
import ItTask from '@/lib/models/ItTask';
import { getAuthUser, requireRole } from '@/lib/auth';
import { formatInOfficeTz } from '@/lib/ist-time';
import { getLateClockDeadline, hasCompanyVisitOnRecord } from '@/lib/attendance-policy';
import { isOnApprovedLeave, joinedOnOrBefore } from '@/lib/auto-absent';
import { candidateDateMongoQuery } from '@/lib/candidate-dates';
import { computeRecruiterDayPerformance, isSubjectToRecruitment40Clause } from '@/lib/recruiter-targets';
import { countLeaveDays } from '@/lib/leave-policy';

export const dynamic = 'force-dynamic';

// GET /api/admin/required-actions
// Live Super Admin operational digest for today (IST): pending leaves, low attendance, low joiners / <40%, and pending approvals.
export async function GET(request) {
  try {
    const authUser = getAuthUser(request);
    if (!authUser) {
      return NextResponse.json({ error: 'Access token required' }, { status: 401 });
    }
    if (!requireRole(authUser, ['super_admin'])) {
      return NextResponse.json({ error: 'Forbidden: Super Admin only' }, { status: 403 });
    }

    await connectDB();

    const nowIst = formatInOfficeTz(new Date());
    const todayIso = nowIst.date;
    const nowMinutes = nowIst.hour * 60 + nowIst.minute;
    const isSunday = new Date(`${todayIso}T12:00:00Z`).getUTCDay() === 0;
    const todayCandQuery = candidateDateMongoQuery(todayIso) || { date: todayIso };

    const [
      users,
      relevantLeaves,
      todayAttendances,
      todayCandidates,
      pendingInvoices,
      pendingExpenses,
      pendingTimesheets,
      pendingItTasks,
    ] = await Promise.all([
      User.find({ status: { $in: ['active', 'on_leave'] } })
        .select('name email employee_id role designation status avatar_url login_time joining_date')
        .sort({ name: 1 })
        .lean(),
      Leave.find({
        $or: [
          { status: 'pending' },
          { status: 'approved', start_date: { $lte: todayIso }, end_date: { $gte: todayIso } },
        ],
      })
        .populate('user_id', 'name employee_id designation avatar_url role')
        .sort({ applied_date: -1 })
        .lean(),
      Attendance.find({ date: todayIso }).lean(),
      Candidate.find(todayCandQuery)
        .select('name employee date callStatus response followUp1 followUp2 followUp3 category')
        .lean()
        .catch(() => []),
      ClientInvoice.find({
        stage: 'raised',
        approvalStatus: { $ne: 'approved' },
        'approvals.superAdmin.status': 'pending',
      })
        .select('invoiceNo client amount bi ai invoiceDate dueDate approvalStatus approvals')
        .sort({ createdAt: -1 })
        .limit(15)
        .lean()
        .catch(() => []),
      Expense.find({ status: 'pending' })
        .populate('user_id', 'name employee_id')
        .sort({ createdAt: -1 })
        .limit(15)
        .lean()
        .catch(() => []),
      Timesheet.find({ status: 'pending' })
        .populate('user_id', 'name employee_id')
        .sort({ createdAt: -1 })
        .limit(15)
        .lean()
        .catch(() => []),
      ItTask.find({ status: 'Submitted for Review' })
        .select('title category priority updatedAt assigned_to')
        .sort({ updatedAt: -1 })
        .limit(15)
        .lean()
        .catch(() => []),
    ]);

    const normalizedUsers = users.map((u) => ({
      ...u,
      id: u._id.toString(),
    }));
    const userById = new Map(normalizedUsers.map((u) => [u.id, u]));
    const attByUid = new Map(todayAttendances.map((a) => [String(a.user_id), a]));

    const approvedTodayLeaves = relevantLeaves
      .filter((l) => l.status === 'approved')
      .map((l) => ({
        uid: l.user_id?._id?.toString() || l.user_id?.toString() || '',
        status: l.status,
        start_date: l.start_date,
        end_date: l.end_date,
        employee_name: l.user_id?.name || '',
      }));

    // 1. Pending Leave Requests (for inline Approve / Reject by Super Admin)
    const pendingLeaves = relevantLeaves
      .filter((l) => l.status === 'pending')
      .map((l) => {
        const uid = l.user_id?._id?.toString() || l.user_id?.toString() || '';
        const fallbackEmp = userById.get(uid);
        return {
          id: l._id.toString(),
          uid,
          employeeName: l.user_id?.name || fallbackEmp?.name || 'Employee',
          employeeId: l.user_id?.employee_id || fallbackEmp?.employee_id || 'EMP',
          designation: l.user_id?.designation || fallbackEmp?.designation || 'Staff',
          role: l.user_id?.role || fallbackEmp?.role || 'employee',
          avatarUrl: l.user_id?.avatar_url || fallbackEmp?.avatar_url || null,
          type: l.leave_type || 'casual',
          start: l.start_date,
          end: l.end_date,
          totalDays: l.total_days || countLeaveDays(l.start_date, l.end_date),
          paidDays: l.paid_days ?? 0,
          unpaidDays: l.unpaid_days ?? 0,
          payType: l.pay_type || 'paid',
          reason: l.reason || '',
          applied: l.applied_date || '',
        };
      });

    // 2. Low Attendance Today (Unpunched past login deadline, Late, or Marked Absent)
    const lowAttendanceToday = [];
    for (const u of normalizedUsers) {
      if (u.role === 'super_admin') continue;
      if (!joinedOnOrBefore(u, todayIso)) continue;
      if (isOnApprovedLeave(approvedTodayLeaves, u, todayIso)) continue;

      const att = attByUid.get(u.id);
      if (att && hasCompanyVisitOnRecord(att)) continue;

      const dl = getLateClockDeadline(u, null);
      const deadlineMins = dl.deadlineH * 60 + dl.deadlineMin;

      const st = String(att?.status || '').toLowerCase();
      const src = String(att?.source || 'clock').toLowerCase();
      const hasPunch = Boolean(att?.check_in_time);

      if (st === 'absent') {
        lowAttendanceToday.push({
          id: u.id,
          name: u.name,
          employeeId: u.employee_id || 'EMP',
          designation: u.designation || 'Staff',
          role: u.role,
          avatarUrl: u.avatar_url || null,
          issueType: 'absent',
          badge: 'Marked Absent',
          detail: att?.note || 'Marked absent today',
          severity: 'high',
          checkInTime: null,
        });
      } else if (st === 'late') {
        lowAttendanceToday.push({
          id: u.id,
          name: u.name,
          employeeId: u.employee_id || 'EMP',
          designation: u.designation || 'Staff',
          role: u.role,
          avatarUrl: u.avatar_url || null,
          issueType: 'late',
          badge: `Late (${att?.check_in_time || ''})`,
          detail: `Clocked in after ${dl.deadlineLabel} deadline`,
          severity: 'medium',
          checkInTime: att?.check_in_time || null,
        });
      } else if (!isSunday && (!att || (src === 'sheet' && !hasPunch) || !hasPunch) && nowMinutes > deadlineMins) {
        lowAttendanceToday.push({
          id: u.id,
          name: u.name,
          employeeId: u.employee_id || 'EMP',
          designation: u.designation || 'Staff',
          role: u.role,
          avatarUrl: u.avatar_url || null,
          issueType: 'no_punch',
          badge: 'No Punch',
          detail: `Not clocked in yet (shift grace ended ${dl.deadlineLabel})`,
          severity: 'high',
          checkInTime: null,
        });
      }
    }

    // Sort high severity (absent / no_punch) first
    lowAttendanceToday.sort((a, b) => {
      const rank = { absent: 0, no_punch: 1, late: 2 };
      return (rank[a.issueType] ?? 9) - (rank[b.issueType] ?? 9) || a.name.localeCompare(b.name);
    });

    // 3. Low Joiners & <40% Recruitment Performance Today
    const lowJoinersToday = [];
    if (!isSunday) {
      for (const u of normalizedUsers) {
        if (!isSubjectToRecruitment40Clause(u)) continue;
        if (!joinedOnOrBefore(u, todayIso)) continue;
        if (isOnApprovedLeave(approvedTodayLeaves, u, todayIso)) continue;

        const att = attByUid.get(u.id);
        if (att && (att.status === 'absent' || hasCompanyVisitOnRecord(att))) continue;

        const perf = computeRecruiterDayPerformance({
          candidates: todayCandidates,
          empName: u.name,
          sheetDate: todayIso,
          user: u,
          dbUsers: normalizedUsers,
        });

        const isBelow40 = perf.pct < 40;
        const isZeroJoiners = perf.jnds === 0;
        if (isBelow40 || isZeroJoiners) {
          lowJoinersToday.push({
            id: u.id,
            name: u.name,
            employeeId: u.employee_id || 'EMP',
            designation: u.designation || 'Recruiter',
            avatarUrl: u.avatar_url || null,
            pct: perf.pct,
            calls: perf.calls,
            itvs: perf.itvs,
            walks: perf.walks,
            sels: perf.sels,
            jnds: perf.jnds,
            targets: perf.targets,
            isBelow40,
            isZeroJoiners,
          });
        }
      }
      lowJoinersToday.sort(
        (a, b) => a.pct - b.pct || a.jnds - b.jnds || a.calls - b.calls
      );
    }

    // 4. Other Pending Approvals (Invoices, Timesheets, Expenses, IT Tasks for Review)
    const otherPendingActions = [
      ...pendingInvoices.map((inv) => ({
        id: `inv-${inv._id}`,
        kind: 'invoice',
        badge: 'Invoice Approval',
        title: `${inv.invoiceNo || 'Invoice'} · ${inv.client || 'Client'}`,
        subtitle: `Amount ₹${Number(inv.amount || inv.bi || 0).toLocaleString()} · Due ${inv.dueDate || inv.invoiceDate || todayIso}`,
        href: '/approvals/invoices',
      })),
      ...pendingItTasks.map((t) => ({
        id: `it-${t._id}`,
        kind: 'it_task',
        badge: 'IT Review Pending',
        title: t.title,
        subtitle: `${t.category || 'IT'} · Priority ${t.priority || 'Medium'}`,
        href: '/admin/it-tasks',
      })),
      ...pendingTimesheets.map((ts) => ({
        id: `ts-${ts._id}`,
        kind: 'timesheet',
        badge: 'Timesheet Approval',
        title: `${ts.user_id?.name || 'Employee'} · ${ts.project || 'Work Log'}`,
        subtitle: `${ts.date || todayIso} · ${ts.duration || 0}h · ${ts.task || ''}`,
        href: '/campaign/timesheets',
      })),
      ...pendingExpenses.map((ex) => ({
        id: `exp-${ex._id}`,
        kind: 'expense',
        badge: 'Expense Approval',
        title: `${ex.user_id?.name || 'Employee'} · ${ex.title}`,
        subtitle: `₹${Number(ex.amount || 0).toLocaleString()} · ${ex.category || 'Expense'} · ${ex.date || todayIso}`,
        href: '/admin/expenses',
      })),
    ];

    const counts = {
      leaves: pendingLeaves.length,
      attendance: lowAttendanceToday.length,
      joiners: lowJoinersToday.length,
      other: otherPendingActions.length,
      total:
        pendingLeaves.length +
        lowAttendanceToday.length +
        lowJoinersToday.length +
        otherPendingActions.length,
    };

    return NextResponse.json({
      date: todayIso,
      isSunday,
      counts,
      pendingLeaves,
      lowAttendanceToday,
      lowJoinersToday,
      otherPendingActions,
    });
  } catch (err) {
    console.error('GET /api/admin/required-actions error:', err);
    return NextResponse.json({ error: 'Failed to load required actions' }, { status: 500 });
  }
}
