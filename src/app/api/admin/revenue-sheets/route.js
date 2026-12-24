import mongoose from 'mongoose';
import { NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import User from '@/lib/models/User';
import Candidate from '@/lib/models/Candidate';
import JoinerEntry from '@/lib/models/JoinerEntry';
import { getAuthUser, requireRole } from '@/lib/auth';
import { buildRevenueSheetData, MIN_REVENUE_DATE, MIN_REVENUE_MONTH } from '@/lib/revenue-sheets';
import { normalizeCandidateDate } from '@/lib/candidate-dates';
import { currentMonthKey, parseMonthKey } from '@/lib/campaign-weeks';

export const dynamic = 'force-dynamic';

// GET /api/admin/revenue-sheets?month=2026-11
// Restricted exclusively to Super Admin
export async function GET(request) {
  try {
    const authUser = getAuthUser(request);
    if (!authUser) {
      return NextResponse.json({ error: 'Access token required' }, { status: 401 });
    }
    if (!requireRole(authUser, ['super_admin'])) {
      return NextResponse.json(
        { error: 'Forbidden: Revenue Sheets are restricted to Super Admin only.' },
        { status: 403 }
      );
    }

    await connectDB();
    const url = new URL(request.url);
    const requestedMonth = url.searchParams.get('month') || '';

    const now = new Date();
    const curMonth = currentMonthKey(now);
    const effectiveDefaultMonth = curMonth >= MIN_REVENUE_MONTH ? curMonth : MIN_REVENUE_MONTH;
    const targetMonth =
      requestedMonth && parseMonthKey(requestedMonth) && requestedMonth >= MIN_REVENUE_MONTH
        ? requestedMonth
        : effectiveDefaultMonth;

    // Fetch small metadata + distinct candidate date strings (~167ms) instead of streaming all 26k+ candidate rows
    const [users, joinerEntries, distinctDates] = await Promise.all([
      User.find({}, 'name role employee_id status').lean(),
      JoinerEntry.find({}).lean(),
      Candidate.distinct('date'),
    ]);

    const extraAvailableMonths = [];
    const targetMonthDateStrings = [];
    for (const rawDate of distinctDates) {
      const iso = normalizeCandidateDate(rawDate);
      if (!iso || iso < MIN_REVENUE_DATE) continue;
      const ym = iso.slice(0, 7);
      extraAvailableMonths.push(ym);
      if (ym === targetMonth && typeof rawDate === 'string' && rawDate.length > 0) {
        targetMonthDateStrings.push(rawDate);
      }
    }

    const joinerCandIds = Array.from(
      new Set(
        joinerEntries
          .map((j) => String(j.candidateId || '').trim())
          .filter((cid) => cid && mongoose.Types.ObjectId.isValid(cid))
      )
    ).map((cid) => new mongoose.Types.ObjectId(cid));

    const parsedMonth = parseMonthKey(targetMonth);
    const startUtc = new Date(Date.UTC(parsedMonth.year, parsedMonth.month - 1, 1, 0, 0, 0) - 6 * 3600 * 1000);
    const endUtc = new Date(Date.UTC(parsedMonth.year, parsedMonth.month, 0, 23, 59, 59, 999));

    // Only pull walk-in/selection/joined/inactive candidates for targetMonth (+ any JoinerEntry-linked rows)
    const activityMatcher = {
      $or: [
        { category: { $in: ['walkins', 'selected', 'joined', 'Walkins', 'Selected', 'Joined', 'WALKINS', 'SELECTED', 'JOINED'] } },
        { response: /walk|visit|select|hired|join|inactive|drop|left|resign|abscond/i },
        { followUp1: /walk|visit|select|hired|join|inactive|drop|left|resign|abscond/i },
        { followUp2: /walk|visit|select|hired|join|inactive|drop|left|resign|abscond/i },
        { followUp3: /walk|visit|select|hired|join|inactive|drop|left|resign|abscond/i },
        { callStatus: /walk|visit|select|hired|join|reject/i },
      ],
    };

    const monthDateMatcher = {
      $or: [
        ...(targetMonthDateStrings.length > 0 ? [{ date: { $in: targetMonthDateStrings } }] : []),
        { date: { $in: ['', null] }, createdAt: { $gte: startUtc, $lte: endUtc } },
      ],
    };

    const candOrClauses = [{ $and: [monthDateMatcher, activityMatcher] }];
    if (joinerCandIds.length > 0) {
      candOrClauses.push({ _id: { $in: joinerCandIds } });
    }

    const candidates = await Candidate.find(
      candOrClauses.length === 1 ? candOrClauses[0] : { $or: candOrClauses },
      'name number date employee company process response followUp1 followUp2 followUp3 category callStatus createdAt'
    ).lean();

    const payload = buildRevenueSheetData({
      monthKey: targetMonth,
      users: users.map((u) => ({ ...u, id: u._id.toString() })),
      candidates: candidates.map((c) => ({ ...c, id: c._id.toString() })),
      joinerEntries: joinerEntries.map((j) => ({ ...j, id: j._id.toString() })),
      extraAvailableMonths,
      now,
    });

    return NextResponse.json(payload);
  } catch (err) {
    console.error('Revenue Sheets GET Error:', err);
    return NextResponse.json({ error: 'Failed to generate revenue sheets' }, { status: 500 });
  }
}
