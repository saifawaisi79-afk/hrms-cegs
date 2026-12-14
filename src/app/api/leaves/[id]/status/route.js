import { NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import Leave from '@/lib/models/Leave';
import User from '@/lib/models/User';
import Attendance from '@/lib/models/Attendance';
import { getAuthUser, requireRole } from '@/lib/auth';
import { recalculateUserLeavesAndPayroll } from '@/lib/attendance-deductions';
import { istIsoDate } from '@/lib/ist-time';
import { isWorkedAttendanceForDay } from '@/lib/user-status';
import { syncStaleOnLeaveStatuses } from '@/lib/leave-status-sync';

// PUT /api/leaves/[id]/status
export async function PUT(request, { params }) {
  const authUser = getAuthUser(request);
  if (!authUser) return NextResponse.json({ error: 'Access token required' }, { status: 401 });
  if (!requireRole(authUser, ['super_admin'])) {
    return NextResponse.json({ error: 'Forbidden: Only Super Admin can approve or reject leave requests' }, { status: 403 });
  }

  const { status, rejection_reason } = await request.json();
  if (!['approved', 'rejected'].includes(status)) {
    return NextResponse.json({ error: 'Invalid leave status' }, { status: 400 });
  }

  await connectDB();
  const leave = await Leave.findById(params.id);
  if (!leave) return NextResponse.json({ error: 'Leave request not found' }, { status: 404 });

  leave.status = status;
  leave.approved_by = authUser.id;
  leave.rejection_reason = rejection_reason || null;
  await leave.save();

  const todayStr = istIsoDate();
  if (status === 'approved') {
    if (todayStr >= leave.start_date && todayStr <= leave.end_date) {
      const todayAtt = await Attendance.findOne({
        user_id: leave.user_id,
        date: todayStr,
      })
        .select('status source check_in_time')
        .lean();
      if (isWorkedAttendanceForDay(todayAtt)) {
        await User.updateOne(
          { _id: leave.user_id, status: 'on_leave' },
          { $set: { status: 'active' } }
        );
      } else {
        await User.findByIdAndUpdate(leave.user_id, { status: 'on_leave' });
      }
    }
  } else if (status === 'rejected') {
    await syncStaleOnLeaveStatuses([leave.user_id]);
  }

  let syncedMonths = [];
  try {
    syncedMonths = await recalculateUserLeavesAndPayroll(
      leave.user_id,
      leave.start_date,
      leave.end_date
    );
  } catch (err) {
    console.warn('recalculateUserLeavesAndPayroll warning:', err?.message || err);
  }

  const refreshed = await Leave.findById(params.id).lean();
  return NextResponse.json({
    message: `Leave request has been ${status}`,
    leave: refreshed
      ? {
        id: refreshed._id.toString(),
        status: refreshed.status,
        pay_type: refreshed.pay_type,
        paid_days: refreshed.paid_days,
        unpaid_days: refreshed.unpaid_days,
        total_days: refreshed.total_days,
      }
      : null,
    syncedMonths,
  });
}
