import { NextResponse } from 'next/server';
import { getAuthUser, requireRole } from '@/lib/auth';
import { formatPayrollFilename } from '@/lib/payroll-export';
import { loadAuthoritativePayrollExportData } from '@/lib/payroll-server-export';
import { generatePayrollPdfBuffer } from '@/lib/generatePayrollPdf';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

async function handlePdfExport(request, params) {
  const authUser = getAuthUser(request);
  if (!authUser) {
    return NextResponse.json({ error: 'Access token required' }, { status: 401 });
  }
  if (!requireRole(authUser, ['super_admin'])) {
    return NextResponse.json(
      { error: 'Forbidden. Only Super Admin can export all staff payroll & bank details.' },
      { status: 403 }
    );
  }

  const now = new Date();
  const numMonth = parseInt(String(params?.month ?? now.getMonth() + 1), 10);
  const numYear = parseInt(String(params?.year ?? now.getFullYear()), 10);

  if (
    !Number.isInteger(numMonth) ||
    numMonth < 1 ||
    numMonth > 12 ||
    !Number.isInteger(numYear) ||
    numYear < 2020 ||
    numYear > 2100
  ) {
    return NextResponse.json({ error: 'Valid month (1-12) and year are required.' }, { status: 400 });
  }

  try {
    const exportData = await loadAuthoritativePayrollExportData({
      month: numMonth,
      year: numYear,
      search: params?.search || '',
      userIds: Array.isArray(params?.userIds) ? params.userIds : null,
    });

    const pdfBuffer = await generatePayrollPdfBuffer(exportData);
    const filename = formatPayrollFilename(numMonth, numYear, 'pdf');

    return new Response(pdfBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-cache, no-store, must-revalidate',
      },
    });
  } catch (err) {
    console.error('Payroll PDF export failed:', err);
    return NextResponse.json(
      { error: 'Failed to generate Payroll & Bank Register PDF', details: err.message },
      { status: 500 }
    );
  }
}

export async function POST(request) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  return handlePdfExport(request, body);
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  return handlePdfExport(request, {
    month: searchParams.get('month'),
    year: searchParams.get('year'),
    search: searchParams.get('search') || '',
  });
}
