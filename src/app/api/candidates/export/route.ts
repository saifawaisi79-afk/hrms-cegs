import { NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import Candidate from '@/lib/models/Candidate';
import User from '@/lib/models/User';
import { getAuthUser } from '@/lib/auth';
import {
  CALL_STATUS_BUCKETS,
  CANDIDATE_LANGUAGE_CATALOG,
  QUALIFICATION_BUCKETS,
  buildCandidateCsvString,
  buildCandidateExcelBuffer,
  canExportCandidateData,
  extractCanonicalLanguages,
  filterCandidatesForExport,
  formatCandidateExportFilename,
  formatCandidateExportRows,
  formatYmLabel,
  resolveCandidateIsoDate,
} from '@/lib/candidate-export';
import { CANDIDATE_PDF_MAX_ROWS, generateCandidatePdfBuffer } from '@/lib/generateCandidatePdf';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const CANDIDATE_EXPORT_PROJECTION =
  'slNo date time name number languages qualification response callStatus location company experience followUp1 followUp2 followUp3 category employee createdAt';

function buildMonthPreFilter(months = []) {
  const validMonths = (Array.isArray(months) ? months : [])
    .map((m) => String(m || '').trim())
    .filter((m) => /^\d{4}-\d{2}$/.test(m));

  if (validMonths.length === 0) return {};

  const orClauses: Record<string, unknown>[] = [];
  for (const ym of validMonths) {
    const [year, monthStr] = ym.split('-');
    const monthNum = parseInt(monthStr, 10);
    // Matches YYYY-MM-DD as well as DD/MM/YYYY, D/M/YYYY, DD-MM-YYYY, DD.MM.YYYY
    const dmyRegex = new RegExp(`^\\s*\\d{1,2}[\\/\\-.]0?${monthNum}[\\/\\-.]${year}\\s*$`);
    const isoRegex = new RegExp(`^\\s*${year}-${monthStr}`);
    orClauses.push({ date: { $regex: dmyRegex } });
    orClauses.push({ date: { $regex: isoRegex } });

    // Also include rows whose date field is blank but createdAt falls in that month
    const startUtc = new Date(Date.UTC(Number(year), monthNum - 1, 1, 0, 0, 0) - 6 * 3600 * 1000);
    const endUtc = new Date(Date.UTC(Number(year), monthNum, 0, 23, 59, 59, 999));
    orClauses.push({
      $and: [{ $or: [{ date: '' }, { date: null }] }, { createdAt: { $gte: startUtc, $lte: endUtc } }],
    });
  }
  return { $or: orClauses };
}

function forbiddenResponse() {
  return NextResponse.json(
    { error: 'Forbidden. Candidate Data Export is strictly restricted to HR and Super Admin portals.' },
    { status: 403 }
  );
}

/**
 * GET /api/candidates/export?mode=meta
 * Returns distinct months (with counts), companies, recruiters, locations, and language catalog.
 */
export async function GET(request: Request) {
  try {
    const authUser = getAuthUser(request);
    if (!authUser) {
      return NextResponse.json({ error: 'Access token required' }, { status: 401 });
    }
    if (!canExportCandidateData(authUser)) {
      return forbiddenResponse();
    }

    await connectDB();
    const [candRows, staffUsers] = await Promise.all([
      Candidate.find({})
        .select('date createdAt company employee languages location')
        .lean(),
      User.find({ status: { $ne: 'inactive' } })
        .select('name role designation title')
        .lean(),
    ]);

    const monthCounts = new Map<string, number>();
    const companyCounts = new Map<string, number>();
    const recruiterSet = new Set<string>();
    const locationCounts = new Map<string, number>();
    const langCounts = new Map<string, number>();

    for (const c of candRows) {
      const iso = resolveCandidateIsoDate(c);
      const ym = iso ? iso.slice(0, 7) : '';
      if (ym) monthCounts.set(ym, (monthCounts.get(ym) || 0) + 1);

      const comp = String(c.company || '').trim().toUpperCase().replace(/\s+/g, ' ');
      if (comp && comp !== 'SELECT COMPANY') {
        companyCounts.set(comp, (companyCounts.get(comp) || 0) + 1);
      }

      const emp = String(c.employee || '').trim();
      if (emp) recruiterSet.add(emp);

      const loc = String(c.location || '').trim().toUpperCase().replace(/\s+/g, ' ');
      if (loc && loc.length >= 2 && !/^\d+$/.test(loc)) {
        locationCounts.set(loc, (locationCounts.get(loc) || 0) + 1);
      }

      for (const lk of extractCanonicalLanguages(c.languages)) {
        langCounts.set(lk, (langCounts.get(lk) || 0) + 1);
      }
    }

    for (const u of staffUsers) {
      const role = String(u.role || '').toLowerCase();
      if (role !== 'super_admin' && role !== 'it_team' && u.name) {
        recruiterSet.add(String(u.name).trim());
      }
    }

    const months = Array.from(monthCounts.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([ym, count]) => ({ ym, label: formatYmLabel(ym), count }));

    const companies = Array.from(companyCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));

    const locations = Array.from(locationCounts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 60)
      .map(([name, count]) => ({ name, count }));

    const recruiters = Array.from(recruiterSet).sort((a, b) => a.localeCompare(b));

    const languages = CANDIDATE_LANGUAGE_CATALOG.map((item) => ({
      key: item.key,
      label: item.label,
      count: langCounts.get(item.key) || 0,
    }));

    return NextResponse.json({
      totalCandidates: candRows.length,
      months,
      languages,
      companies,
      recruiters,
      locations,
      callStatusBuckets: CALL_STATUS_BUCKETS,
      qualificationBuckets: QUALIFICATION_BUCKETS,
      pdfMaxRows: CANDIDATE_PDF_MAX_ROWS,
    });
  } catch (err: any) {
    console.error('Candidate Export Meta Error:', err);
    return NextResponse.json({ error: 'Failed to load candidate filter metadata' }, { status: 500 });
  }
}

/**
 * POST /api/candidates/export
 * Body: { mode: 'preview' | 'download', format: 'xlsx' | 'csv' | 'pdf', filters: {...} }
 */
export async function POST(request: Request) {
  try {
    const authUser = getAuthUser(request);
    if (!authUser) {
      return NextResponse.json({ error: 'Access token required' }, { status: 401 });
    }
    if (!canExportCandidateData(authUser)) {
      return forbiddenResponse();
    }

    let body: any = {};
    try {
      body = await request.json();
    } catch {
      body = {};
    }

    const mode = body?.mode === 'download' ? 'download' : 'preview';
    const format = String(body?.format || 'xlsx').toLowerCase();
    const filters = body?.filters && typeof body.filters === 'object' ? body.filters : {};

    await connectDB();
    const mongoQuery = buildMonthPreFilter(filters.months);
    const rawCandidates = await Candidate.find(mongoQuery)
      .select(CANDIDATE_EXPORT_PROJECTION)
      .lean();

    const filtered = filterCandidatesForExport(rawCandidates, filters);
    const formattedRows = formatCandidateExportRows(filtered);

    if (mode === 'preview') {
      const byStage: Record<string, number> = {};
      const byMonth: Record<string, number> = {};
      for (const r of formattedRows) {
        byStage[r.stage] = (byStage[r.stage] || 0) + 1;
        const ym = r.isoDate ? r.isoDate.slice(0, 7) : 'Unknown';
        byMonth[ym] = (byMonth[ym] || 0) + 1;
      }

      return NextResponse.json({
        totalMatched: formattedRows.length,
        pdfMaxRows: CANDIDATE_PDF_MAX_ROWS,
        canExportPdf: formattedRows.length <= CANDIDATE_PDF_MAX_ROWS,
        summaryByStage: byStage,
        summaryByMonth: byMonth,
        preview: formattedRows.slice(0, 50),
      });
    }

    if (format === 'csv') {
      const csv = buildCandidateCsvString(formattedRows);
      const filename = formatCandidateExportFilename(filters, 'csv');
      return new Response(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-cache, no-store, must-revalidate',
        },
      });
    }

    if (format === 'pdf') {
      if (formattedRows.length > CANDIDATE_PDF_MAX_ROWS) {
        return NextResponse.json(
          {
            error: `PDF export supports up to ${CANDIDATE_PDF_MAX_ROWS.toLocaleString('en-IN')} rows (matched ${formattedRows.length.toLocaleString('en-IN')}). Please narrow your filters or download Excel (.xlsx) / CSV for full data.`,
          },
          { status: 400 }
        );
      }
      const pdfBuffer = await generateCandidatePdfBuffer(formattedRows, filters);
      const filename = formatCandidateExportFilename(filters, 'pdf');
      return new Response(new Uint8Array(pdfBuffer), {
        status: 200,
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-cache, no-store, must-revalidate',
        },
      });
    }

    // Default: Excel (.xlsx)
    const excelBuffer = buildCandidateExcelBuffer(formattedRows, filters);
    const filename = formatCandidateExportFilename(filters, 'xlsx');
    return new Response(new Uint8Array(excelBuffer), {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
    });
  } catch (err: any) {
    console.error('Candidate Export POST Error:', err);
    return NextResponse.json(
      { error: 'Failed to export candidate data', details: err?.message },
      { status: 500 }
    );
  }
}
