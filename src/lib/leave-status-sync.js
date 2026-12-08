import User from '@/lib/models/User';
import Attendance from '@/lib/models/Attendance';
import Leave from '@/lib/models/Leave';
import { istIsoDate } from '@/lib/ist-time';
import {
  isApprovedLeaveCoveringDate,
  isWorkedAttendanceForDay,
  resolveEffectiveUserStatus,
} from '@/lib/user-status';

/**
 * Restores any users stuck with status === 'on_leave' back to 'active' in MongoDB
 * when they have no approved leave covering today (IST) OR already have worked
 * attendance (clock-in / HR override) for today.
 */
export async function syncStaleOnLeaveStatuses(targetUserIds = null, refDate = new Date()) {
  const todayIst = istIsoDate(refDate);

  const query =
    Array.isArray(targetUserIds) && targetUserIds.length > 0
      ? { _id: { $in: targetUserIds }, status: 'on_leave' }
      : { status: 'on_leave' };

  const onLeaveUsers = await User.find(query).select('_id status').lean();
  if (onLeaveUsers.length === 0) {
    return { checked: 0, restoredIds: [], todayIst };
  }

  const userIds = onLeaveUsers.map((u) => u._id);

  const [todayAttendances, activeApprovedLeaves] = await Promise.all([
    Attendance.find({
      user_id: { $in: userIds },
      date: todayIst,
    })
      .select('user_id status source check_in_time')
      .lean(),
    Leave.find({
      user_id: { $in: userIds },
      status: 'approved',
      start_date: { $lte: todayIst },
      end_date: { $gte: todayIst },
    })
      .select('user_id start_date end_date status')
      .lean(),
  ]);

  const presentUserIds = new Set();
  for (const att of todayAttendances) {
    if (isWorkedAttendanceForDay(att)) {
      presentUserIds.add(String(att.user_id));
    }
  }

  const onApprovedLeaveTodayIds = new Set();
  for (const lv of activeApprovedLeaves) {
    if (isApprovedLeaveCoveringDate(lv, todayIst)) {
      onApprovedLeaveTodayIds.add(String(lv.user_id));
    }
  }

  const toRestoreIds = [];
  for (const u of onLeaveUsers) {
    const uid = String(u._id);
    const nextStatus = resolveEffectiveUserStatus(u.status, {
      isPresentToday: presentUserIds.has(uid),
      hasApprovedLeaveToday: onApprovedLeaveTodayIds.has(uid),
    });
    if (nextStatus === 'active') {
      toRestoreIds.push(u._id);
    }
  }

  if (toRestoreIds.length > 0) {
    await User.updateMany(
      { _id: { $in: toRestoreIds }, status: 'on_leave' },
      { $set: { status: 'active' } }
    );
  }

  return {
    checked: onLeaveUsers.length,
    restoredIds: toRestoreIds.map(String),
    todayIst,
  };
}

/**
 * Restores a user from 'on_leave' to 'active' immediately when they punch in or
 * receive a Present attendance override on today's IST date.
 */
export async function restoreUserActiveOnPresence(userId, dateIso, refDate = new Date()) {
  if (!userId) return false;
  const todayIst = istIsoDate(refDate);
  if (dateIso && String(dateIso).slice(0, 10) !== todayIst) return false;

  const res = await User.updateOne(
    { _id: userId, status: 'on_leave' },
    { $set: { status: 'active' } }
  );
  return (res?.modifiedCount || 0) > 0;
}
