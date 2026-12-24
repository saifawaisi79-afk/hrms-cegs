import { NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import Leave from '@/lib/models/Leave';
import User from '@/lib/models/User';
import Attendance from '@/lib/models/Attendance';
import { getAuthUser } from '@/lib/auth';
import {
  allocateLeaveRequestForUser,
  calcLeaveBalance,
  countLeaveDays,
} from '@/lib/leave-policy';

function safeListAvatarUrl(url) {
  if (!url || typeof url !== 'string') return null;
  if (url.startsWith('data:') && url.length > 500) return null;
  return url;
}

function flattenLeave(l) {
  const obj = l.toObject ? l.toObject() : l;
  return {
    ...obj,
    id: obj._id?.toString(),
    _id: obj._id?.toString(),
    user_id: obj.user_id?._id?.toString() || obj.user_id?.toString() || null,
    uid: obj.user_id?._id?.toString() || obj.user_id?.toString() || null,
    type: obj.leave_type,
    start: obj.start_date,
    end: obj.end_date,
    applied: obj.applied_date,
    payType: obj.pay_type || 'paid',
    paidDays: obj.paid_days || 0,
    unpaidDays: obj.unpaid_days || 0,
    totalDays: obj.total_days || 0,
    employee_name: obj.user_id?.name || null,
    employee_id: obj.user_id?.employee_id || null,
    avatar_url: safeListAvatarUrl(obj.user_id?.avatar_url),
    designation: obj.user_id?.designation || null,
    employee_title: obj.user_id?.designation || (obj.user_id?.role === 'admin' ? 'HR Manager' : obj.user_id?.role === 'finance' ? 'Finance' : 'Recruiter'),
    department_name: obj.user_id?.department_id?.name || null,
    approved_by: obj.approved_by?.toString() || null,
  };
}

function toBalanceLeaves(rows, userId) {
  return rows.map((r) => ({
    uid: userId,
    type: r.leave_type,
    start: r.start_date,
    end: r.end_date,
    status: r.status,
    payType: r.pay_type || 'paid',
    paidDays: r.paid_days || 0,
    unpaidDays: r.unpaid_days || 0,
    totalDays: r.total_days || 0,
  }));
}

// GET /api/leaves
export async function GET(request) {
  const authUser = getAuthUser(request);
  if (!authUser) return NextResponse.json({ error: 'Access token required' }, { status: 401 });

  await connectDB();
  let leaves;
  let absentAttendance;
  // Leave Management global visibility & approve/reject access belong strictly to Super Admin
  const isSuperAdmin = authUser.role === 'super_admin';
  if (!isSuperAdmin) {
    leaves = await Leave.find({ user_id: authUser.id })
      .populate('user_id', 'name employee_id designation role')
      .sort({ applied_date: -1 })
      .lean();
    absentAttendance = await Attendance.find({ user_id: authUser.id, status: 'absent' })
      .populate('user_id', 'name employee_id designation role')
      .sort({ date: -1 })
      .lean();
  } else {
    leaves = await Leave.find({})
      .populate({
        path: 'user_id',
        select: 'name employee_id department_id joining_date designation role',
        populate: { path: 'department_id', select: 'name' },
      })
      .sort({ applied_date: -1 })
      .lean();
    absentAttendance = await Attendance.find({ status: 'absent' })
      .populate('user_id', 'name employee_id designation role')
      .sort({ date: -1 })
      .lean();
  }

  const myRows = await Leave.find({ user_id: authUser.id }).lean();
  const myAttRows = await Attendance.find({ user_id: authUser.id })
    .select('user_id date status check_in_time source note')
    .lean();
  const me = await User.findById(authUser.id).select('joining_date').lean();
  const balance = calcLeaveBalance(
    toBalanceLeaves(myRows, authUser.id),
    authUser.id,
    new Date(),
    me?.joining_date,
    myAttRows
  );

  const absentRecords = absentAttendance.map((a) => ({
    id: a._id?.toString(),
    _id: a._id?.toString(),
    user_id: a.user_id?._id?.toString() || a.user_id?.toString() || null,
    uid: a.user_id?._id?.toString() || a.user_id?.toString() || null,
    date: a.date,
    status: a.status,
    source: a.source || 'override',
    note: a.note || '',
    employee_name: a.user_id?.name || null,
    employee_id: a.user_id?.employee_id || null,
    avatar_url: safeListAvatarUrl(a.user_id?.avatar_url),
    employee_title: a.user_id?.designation || null,
  }));

  return NextResponse.json({
    leaves: leaves.map(flattenLeave),
    absentRecords,
    balance,
  });
}

// POST /api/leaves
export async function POST(request) {
  const authUser = getAuthUser(request);
  if (!authUser) return NextResponse.json({ error: 'Access token required' }, { status: 401 });

  // Super Admin may apply too; policy covers employee + admin primarily
  const { leave_type, start_date, end_date, reason } = await request.json();
  if (!leave_type || !start_date || !end_date) {
    return NextResponse.json({ error: 'Leave type, start date and end date are required' }, { status: 400 });
  }

  const days = countLeaveDays(start_date, end_date);
  if (days < 1) {
    return NextResponse.json({ error: 'Invalid leave date range' }, { status: 400 });
  }

  await connectDB();
  const [myRows, myAttRows, me] = await Promise.all([
    Leave.find({ user_id: authUser.id }).lean(),
    Attendance.find({ user_id: authUser.id }).select('user_id date status check_in_time source note').lean(),
    User.findById(authUser.id).select('joining_date').lean(),
  ]);
  const balanceLeaves = toBalanceLeaves(myRows, authUser.id);
  const balance = calcLeaveBalance(
    balanceLeaves,
    authUser.id,
    new Date(),
    me?.joining_date,
    myAttRows
  );
  const alloc = allocateLeaveRequestForUser(
    balanceLeaves,
    authUser.id,
    start_date,
    end_date,
    leave_type
  );

  const appliedDate = new Date().toISOString().split('T')[0];
  const leave = await Leave.create({
    user_id: authUser.id,
    leave_type,
    start_date,
    end_date,
    reason: reason || '',
    applied_date: appliedDate,
    pay_type: alloc.payType,
    paid_days: alloc.paidDays,
    unpaid_days: alloc.unpaidDays,
    total_days: alloc.totalDays,
  });

  return NextResponse.json(
    {
      id: leave._id.toString(),
      leave_type,
      start_date,
      end_date,
      status: 'pending',
      pay_type: alloc.payType,
      paid_days: alloc.paidDays,
      unpaid_days: alloc.unpaidDays,
      total_days: alloc.totalDays,
      balance_after_request: Math.max(0, balance.available - alloc.paidDays),
    },
    { status: 201 }
  );
}
