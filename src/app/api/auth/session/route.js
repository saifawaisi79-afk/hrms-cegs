import { NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import User from '@/lib/models/User';
import { getAuthUser } from '@/lib/auth';
import { resolveLoginTime } from '@/lib/attendance-policy';
import { syncStaleOnLeaveStatuses } from '@/lib/leave-status-sync';

export async function GET(request) {
  const authUser = getAuthUser(request);
  if (!authUser) {
    return NextResponse.json({ error: 'Access token required' }, { status: 401 });
  }

  // Seed JWTs are valid without a Mongo row
  if (authUser.seed || String(authUser.id || '').startsWith('seed_')) {
    return NextResponse.json({
      user: {
        id: authUser.id,
        employee_id: authUser.employee_id,
        name: authUser.name,
        email: authUser.email,
        role: authUser.role,
        department_id: authUser.department_id || null,
        department_name: null,
        designation: authUser.designation || authUser.title || 'Team Member',
        status: 'active',
        avatar_url: authUser.avatar_url,
        must_change_password: 0,
        last_login: null,
      },
    });
  }

  try {
    await connectDB();
    let user = null;
    if (authUser.id) {
      user = await User.findById(authUser.id).populate('department_id', 'name').lean();
    }
    if (!user && authUser.email) {
      user = await User.findOne({ email: authUser.email.toLowerCase() }).populate('department_id', 'name').lean();
    }

    if (!user) {
      return NextResponse.json({ error: 'User session no longer valid' }, { status: 404 });
    }

    if (user.status === 'on_leave') {
      try {
        const syncRes = await syncStaleOnLeaveStatuses([user._id]);
        if (syncRes.restoredIds.includes(user._id.toString())) {
          user.status = 'active';
        }
      } catch (e) {
        console.warn('session status sync warning:', e?.message || e);
      }
    }

    return NextResponse.json({
      user: {
        id: user._id.toString(),
        employee_id: user.employee_id,
        name: user.name,
        email: user.email,
        role: user.role,
        department_id: user.department_id?._id?.toString() || null,
        department_name: user.department_id?.name || null,
        designation: user.designation,
        joining_date: user.joining_date,
        contact: user.contact,
        status: user.status,
        avatar_url: user.avatar_url,
        basic_salary: user.basic_salary ?? 0,
        salary: user.basic_salary ?? 0,
        allowances: user.allowances ?? 0,
        address: user.address || '',
        dob: user.dob || '',
        employment_type: user.employment_type || 'full_time',
        login_time: resolveLoginTime(user),
        bank_name: user.bank_name || '',
        account_number: user.account_number || '',
        ifsc_code: user.ifsc_code || '',
        emergency_contact: user.emergency_contact || '',
        must_change_password: user.must_change_password ? 1 : 0,
        last_login: user.last_login,
      },
    });
  } catch (err) {
    console.error('Session lookup error:', err);
    return NextResponse.json({ error: 'Internal Server Error' }, { status: 500 });
  }
}
