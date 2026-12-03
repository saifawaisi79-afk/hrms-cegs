import * as XLSX from 'xlsx';

export const PAYROLL_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function cleanText(value, fallback = '') {
  const s = String(value ?? '').trim();
  return s || fallback;
}

function cleanAmount(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

export function formatPayrollPeriod(month, year) {
  const m = Number(month);
  const y = Number(year);
  const monthLabel = PAYROLL_MONTH_NAMES[m - 1] || String(m || '');
  return `${monthLabel} ${y || ''}`.trim();
}

export function formatPayrollFilename(month, year, ext = 'xlsx') {
  const m = Number(month);
  const y = Number(year);
  const monthLabel = PAYROLL_MONTH_NAMES[m - 1] || String(m || 'Month');
  const safeExt = String(ext || 'xlsx').replace(/[^a-z0-9]/gi, '').toLowerCase();
  return `CEGS_Payroll_${monthLabel}_${y}.${safeExt}`;
}

/**
 * Normalizes displayed or server-computed payroll records together with
 * staff bank details into a canonical structure shared by Excel and PDF exports.
 */
export function buildPayrollExportData(records = [], users = [], options = {}) {
  const month = Number(options.month) || Number(records?.[0]?.month) || new Date().getMonth() + 1;
  const year = Number(options.year) || Number(records?.[0]?.year) || new Date().getFullYear();
  const searchQuery = String(options.search || '').trim();
  const periodLabel = formatPayrollPeriod(month, year);

  const userById = new Map();
  for (const u of users || []) {
    const id = String(u?.id || u?._id || '');
    if (id) userById.set(id, u);
  }

  const rows = (records || []).map((rec, idx) => {
    const uid = String(rec?.uid || rec?.user_id?._id || rec?.user_id || '');
    const emp = rec?.emp || (uid ? userById.get(uid) : null) || (typeof rec?.user_id === 'object' ? rec.user_id : null) || {};

    const employeeId = cleanText(emp.employee_id || emp.eid || rec?.employee_id, '-');
    const employeeName = cleanText(emp.name || rec?.employee_name, 'Employee');
    const designation = cleanText(emp.designation || emp.title || rec?.designation, 'Staff');
    const department = cleanText(
      emp.department_name || emp.department_id?.name || rec?.department_name,
      '-'
    );

    const bankName = cleanText(
      emp.bank_name ?? emp.bankName ?? rec?.bank_name ?? rec?.bankName,
      '-'
    );
    const accountNumber = cleanText(
      emp.account_number ?? emp.bankAccount ?? rec?.account_number ?? rec?.bankAccount,
      '-'
    );
    const ifscCode = cleanText(
      emp.ifsc_code ?? emp.bankIfsc ?? rec?.ifsc_code ?? rec?.bankIfsc,
      '-'
    ).toUpperCase();

    const basic = cleanAmount(rec?.basic ?? emp.basic_salary ?? emp.salary ?? rec?.basic_salary ?? 0);
    const allowances = cleanAmount(rec?.allowances ?? emp.allowances ?? 0);
    const overtime = cleanAmount(rec?.overtime ?? 0);
    const bonus = cleanAmount(rec?.bonus ?? 0);
    const overtimeBonus = overtime + bonus;

    const leaveDeduction = cleanAmount(rec?.leaveDeduction ?? rec?.leave_deduction ?? 0);
    const rawTotalDeductions = cleanAmount(rec?.deductions ?? 0);
    const attendancePenalty = cleanAmount(
      rec?.attendancePenalty ??
        rec?.attendance_penalty ??
        Math.max(0, rawTotalDeductions - leaveDeduction)
    );
    const deductions =
      attendancePenalty + leaveDeduction > 0 || rec?.attendancePenalty !== undefined || rec?.leaveDeduction !== undefined
        ? attendancePenalty + leaveDeduction
        : rawTotalDeductions;

    const net = cleanAmount(
      rec?.net ?? rec?.net_salary ?? (basic + allowances + overtimeBonus - deductions)
    );

    const statusNorm = String(rec?.status || 'draft').toLowerCase();
    const isHeld = statusNorm === 'on_hold';
    const isProcessed = statusNorm === 'processed';
    const statusLabel = isHeld ? 'ON HOLD' : isProcessed ? 'PROCESSED' : 'DRAFT';
    const payableNet = isHeld ? 0 : net;

    return {
      sno: idx + 1,
      uid,
      employeeId,
      employeeName,
      designation,
      department,
      periodLabel: formatPayrollPeriod(rec?.month || month, rec?.year || year),
      bankName,
      accountNumber,
      ifscCode,
      basic,
      allowances,
      overtimeBonus,
      attendancePenalty,
      leaveDeduction,
      deductions,
      net,
      payableNet,
      statusRaw: statusNorm,
      statusLabel,
      isHeld,
    };
  });

  const paidRows = rows.filter((r) => !r.isHeld);
  const heldRows = rows.filter((r) => r.isHeld);

  const summary = {
    totalRecords: rows.length,
    paidCount: paidRows.length,
    heldCount: heldRows.length,
    totalBasic: rows.reduce((s, r) => s + r.basic, 0),
    totalAllowances: rows.reduce((s, r) => s + r.allowances, 0),
    totalOvertimeBonus: rows.reduce((s, r) => s + r.overtimeBonus, 0),
    totalAttendancePenalty: rows.reduce((s, r) => s + r.attendancePenalty, 0),
    totalLeaveDeduction: rows.reduce((s, r) => s + r.leaveDeduction, 0),
    totalDeductions: rows.reduce((s, r) => s + r.deductions, 0),
    totalGrossAll: rows.reduce((s, r) => s + r.net, 0),
    totalDisbursed: paidRows.reduce((s, r) => s + r.net, 0),
    totalHeldAmount: heldRows.reduce((s, r) => s + r.net, 0),
    avgSalary:
      paidRows.length > 0
        ? Math.round(paidRows.reduce((s, r) => s + r.net, 0) / paidRows.length)
        : 0,
  };

  return {
    month,
    year,
    periodLabel,
    searchQuery,
    generatedAt: options.generatedAt || new Date().toISOString(),
    rows,
    summary,
  };
}

function textCell(val) {
  return { t: 's', v: String(val ?? '-') };
}

function numCell(val) {
  return { t: 'n', v: Number(val) || 0, z: '#,##0' };
}

/**
 * Builds an Excel (.xlsx) workbook containing staff payroll and bank transfer details.
 * Bank account numbers and IFSC codes are explicitly encoded as text cells so
 * Excel never turns long account numbers into scientific notation.
 */
export function buildPayrollExcelWorkbook(exportData) {
  const { periodLabel, generatedAt, searchQuery, rows, summary } = exportData;
  const generatedText = new Date(generatedAt).toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const subtitleParts = [
    `Period: ${periodLabel}`,
    `Generated: ${generatedText}`,
    `Staff Count: ${summary.totalRecords} (${summary.paidCount} Paid, ${summary.heldCount} On Hold)`,
    `Total Disbursed: INR ${summary.totalDisbursed.toLocaleString('en-IN')}`,
    `Withheld: INR ${summary.totalHeldAmount.toLocaleString('en-IN')}`,
  ];
  if (searchQuery) subtitleParts.push(`Filter: "${searchQuery}"`);

  const headers = [
    'S.No',
    'Employee ID',
    'Employee Name',
    'Designation',
    'Department',
    'Period',
    'Bank Name',
    'Account Number',
    'IFSC Code',
    'Basic (INR)',
    'Allowances (INR)',
    'OT / Bonus (INR)',
    'Breach Cut (INR)',
    'Leave / Abs Cut (INR)',
    'Total Deductions (INR)',
    'Net Salary (INR)',
    'Status',
    'Payable Transfer (INR)',
  ];

  const aoa = [
    ['CAREER EXPERTS GLOBAL SOLUTIONS - PAYROLL & BANK DISBURSEMENT REGISTER'],
    [subtitleParts.join('  |  ')],
    [],
    headers,
  ];

  for (const r of rows) {
    aoa.push([
      { t: 'n', v: r.sno, z: '0' },
      textCell(r.employeeId),
      textCell(r.employeeName),
      textCell(r.designation),
      textCell(r.department),
      textCell(r.periodLabel),
      textCell(r.bankName),
      textCell(r.accountNumber),
      textCell(r.ifscCode),
      numCell(r.basic),
      numCell(r.allowances),
      numCell(r.overtimeBonus),
      numCell(r.attendancePenalty),
      numCell(r.leaveDeduction),
      numCell(r.deductions),
      numCell(r.net),
      textCell(r.statusLabel),
      numCell(r.payableNet),
    ]);
  }

  aoa.push([
    textCell(''),
    textCell('TOTAL'),
    textCell(`All Listed Staff (${summary.totalRecords})`),
    textCell(''),
    textCell(''),
    textCell(periodLabel),
    textCell(''),
    textCell(''),
    textCell(''),
    numCell(summary.totalBasic),
    numCell(summary.totalAllowances),
    numCell(summary.totalOvertimeBonus),
    numCell(summary.totalAttendancePenalty),
    numCell(summary.totalLeaveDeduction),
    numCell(summary.totalDeductions),
    numCell(summary.totalGrossAll),
    textCell(`${summary.paidCount} PAID / ${summary.heldCount} HELD`),
    numCell(summary.totalDisbursed),
  ]);

  aoa.push([]);
  aoa.push([textCell('SUMMARY'), textCell('Paid Employees'), { t: 'n', v: summary.paidCount, z: '0' }, textCell('Total Disbursed (Excl. Hold)'), numCell(summary.totalDisbursed)]);
  aoa.push([textCell(''), textCell('On Hold Employees'), { t: 'n', v: summary.heldCount, z: '0' }, textCell('Total Withheld (On Hold)'), numCell(summary.totalHeldAmount)]);
  aoa.push([textCell(''), textCell('Average Paid Salary'), numCell(summary.avgSalary)]);

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: headers.length - 1 } },
  ];
  ws['!cols'] = [
    { wch: 6 },   // S.No
    { wch: 13 },  // Employee ID
    { wch: 24 },  // Employee Name
    { wch: 22 },  // Designation
    { wch: 18 },  // Department
    { wch: 11 },  // Period
    { wch: 22 },  // Bank Name
    { wch: 22 },  // Account Number
    { wch: 15 },  // IFSC Code
    { wch: 14 },  // Basic
    { wch: 15 },  // Allowances
    { wch: 15 },  // OT / Bonus
    { wch: 15 },  // Breach Cut
    { wch: 17 },  // Leave / Abs Cut
    { wch: 18 },  // Total Deductions
    { wch: 16 },  // Net Salary
    { wch: 13 },  // Status
    { wch: 20 },  // Payable Transfer
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Payroll & Bank Register');
  return wb;
}

export function downloadPayrollExcel(records, users, options = {}) {
  const exportData = buildPayrollExportData(records, users, options);
  const wb = buildPayrollExcelWorkbook(exportData);
  const filename = formatPayrollFilename(exportData.month, exportData.year, 'xlsx');
  XLSX.writeFile(wb, filename, { bookType: 'xlsx' });
  return { filename, exportData };
}
