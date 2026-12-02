import { NextResponse } from 'next/server';
import mongoose from 'mongoose';
import connectDB from '@/lib/db';
import User from '@/lib/models/User';
import Attendance from '@/lib/models/Attendance';
import Leave from '@/lib/models/Leave';
import { getAuthUser } from '@/lib/auth';
import { isTimeStringLate } from '@/lib/attendance-policy';
import { syncPayrollAttendanceDeduction } from '@/lib/attendance-deductions';
import {
  ABSENT_LOOKBACK_DAYS,
  findMissingAbsentees,
  isOnApprovedLeave,
  toIsoDate,
} from '@/lib/auto-absent';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function markAbsentees(request) {
  const authUser = getAuthUser(request);
  const authHeader = request.headers.get('authorization') || '';
  const cronSecret = request.headers.get('x-cron-secret') || '';
  const envSecret = process.env.CRON_SECRET || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  const isCron = !!(envSecret && (cronSecret === envSecret || bearer === envSecret));
  const isVercelCron = (request.headers.get('user-agent') || '').toLowerCase().includes('vercel-cron');
  if (!authUser && !isCron && !isVercelCron) {
    return NextResponse.json({ error: 'Access token required' }, { status: 401 });
  }

  await connectDB();

  const users = await User.find({ status: { $in: ['active', 'on_leave'] } })
    .select('_id name email role designation employee_id status joining_date login_time')
    .lean();

  const mappedUsers = users.map((u) => ({
    id: u._id.toString(),
    name: u.name,
    email: u.email,
    role: u.role,
    designation: u.designation,
    employee_id: u.employee_id,
    status: u.status,
    joining_date: u.joining_date,
    login_time: u.login_time,
  }));
  const userById = new Map(mappedUsers.map((u) => [u.id, u]));

  const since = toIsoDate(new Date(Date.now() - ABSENT_LOOKBACK_DAYS * 24 * 60 * 60 * 1000));
  const attendanceRows = await Attendance.find({ date: { $gte: since } })
    .select('user_id date status check_in_time check_out_time work_hours location_verified source')
    .lean();

  let leaves = [];
  try {
    const leaveRows = await Leave.find({ status: 'approved' }).lean();
    leaves = leaveRows.map((l) => ({
      uid: l.user_id?.toString(),
      status: l.status,
      start_date: l.start_date || l.start,
      end_date: l.end_date || l.end,
      employee_name: l.employee_name,
    }));
  } catch {
    leaves = [];
  }

  let repaired = 0;
  const affectedUserMonths = new Set();
  const trackAffected = (uidStr, iso) => {
    if (!uidStr || !iso || String(iso).length < 7) return;
    affectedUserMonths.add(`${uidStr}:${String(iso).slice(0, 7)}`);
  };

  for (const row of attendanceRows) {
    const uid = row.user_id?.toString();
    const user = userById.get(uid);
    if (!user) continue;

    const src = String(row.source || 'clock').toLowerCase();
    const status = String(row.status || '').toLowerCase();

    // 1. Convert unpunched sheet-inferred rows into true Absent (or delete if on approved leave)
    if (src === 'sheet' && !row.check_in_time) {
      if (isOnApprovedLeave(leaves, user, row.date)) {
        await Attendance.deleteOne({ _id: row._id });
      } else {
        await Attendance.updateOne(
          { _id: row._id },
          {
            $set: {
              status: 'absent',
              check_in_time: null,
              check_out_time: null,
              work_hours: 0,
              source: 'auto',
            },
          }
        );
      }
      repaired += 1;
      trackAffected(uid, row.date);
      continue;
    }

    // 2. Remove auto-absent rows if the employee actually had an approved leave that day
    if (status === 'absent' && !row.check_in_time && isOnApprovedLeave(leaves, user, row.date)) {
      await Attendance.deleteOne({ _id: row._id });
      repaired += 1;
      trackAffected(uid, row.date);
      continue;
    }

    // 3. Re-evaluate genuine clock punches saved as present when check-in was strictly after deadline
    if (src === 'clock' && status === 'present' && row.check_in_time) {
      if (isTimeStringLate(row.check_in_time, null, user)) {
        await Attendance.updateOne({ _id: row._id }, { $set: { status: 'late' } });
        repaired += 1;
      }
    }
  }

  // Refresh attendance after corrections (also catch any stale sheet rows without clock-in across full history)
  const attendanceAfter = (await Attendance.find({ date: { $gte: since } })
    .select('user_id date status check_in_time source')
    .lean()).map((a) => ({
    uid: a.user_id?.toString(),
    date: a.date,
    status: a.status,
    check_in_time: a.check_in_time || null,
    source: a.source || (a.status === 'absent' ? 'auto' : 'clock'),
  }));

  const missing = findMissingAbsentees({
    users: mappedUsers,
    attendance: attendanceAfter,
    leaves,
    now: new Date(),
    lookback: ABSENT_LOOKBACK_DAYS,
  });

  let created = 0;
  for (const m of missing) {
    if (!mongoose.Types.ObjectId.isValid(m.uid)) continue;
    const existing = await Attendance.findOne({ user_id: m.uid, date: m.date });
    if (existing) {
      const eSrc = String(existing.source || 'clock').toLowerCase();
      if (['present', 'late', 'half_day'].includes(String(existing.status)) && (eSrc !== 'sheet' || existing.check_in_time)) {
        continue;
      }
      if (existing.check_in_time) continue;
      if (eSrc === 'sheet' && !existing.check_in_time) {
        await Attendance.updateOne(
          { _id: existing._id },
          {
            $set: {
              status: 'absent',
              check_in_time: null,
              check_out_time: null,
              work_hours: 0,
              source: 'auto',
            },
          }
        );
        repaired += 1;
        trackAffected(m.uid, m.date);
      }
      continue;
    }
    await Attendance.create({
      user_id: m.uid,
      date: m.date,
      check_in_time: null,
      check_out_time: null,
      status: 'absent',
      work_hours: 0,
      location_verified: false,
      source: 'auto',
    });
    created += 1;
    trackAffected(m.uid, m.date);
  }

  for (const key of affectedUserMonths) {
    const [uId, ym] = key.split(':');
    const [yStr, mStr] = (ym || '').split('-');
    const yNum = parseInt(yStr, 10);
    const mNum = parseInt(mStr, 10);
    if (!uId || !yNum || !mNum) continue;
    try {
      await syncPayrollAttendanceDeduction(uId, mNum, yNum);
    } catch (err) {
      console.warn('mark-absent payroll sync warning:', err?.message || err);
    }
  }

  return NextResponse.json({
    ok: true,
    missing: missing.length,
    created,
    purged: repaired,
    date: toIsoDate(),
    absentees: missing,
  });
}

/** Vercel Cron uses GET */
export async function GET(request) {
  try {
    return await markAbsentees(request);
  } catch (error) {
    console.error('mark-absent GET error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(request) {
  try {
    return await markAbsentees(request);
  } catch (error) {
    console.error('mark-absent POST error:', error);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
