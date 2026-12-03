import PDFDocument from 'pdfkit';

function fmtRs(val) {
  return `Rs. ${(Number(val) || 0).toLocaleString('en-IN')}`;
}

function fmtSignedDed(val) {
  const n = Number(val) || 0;
  return n > 0 ? `-Rs. ${n.toLocaleString('en-IN')}` : 'Rs. 0';
}

function truncateText(val, maxLen) {
  const s = String(val ?? '').trim();
  if (!s) return '-';
  return s.length > maxLen ? `${s.slice(0, maxLen - 2)}..` : s;
}

/**
 * Renders the Super Admin Payroll & Bank Details register as a Landscape A4 PDF buffer.
 * Uses WinAnsi-safe ASCII prefixes ("Rs.") compatible with PDFKit's standard Helvetica fonts.
 */
export function generatePayrollPdfBuffer(exportData) {
  return new Promise((resolve, reject) => {
    try {
      const { periodLabel, generatedAt, searchQuery, rows = [], summary = {} } = exportData || {};

      const margin = 28;
      const doc = new PDFDocument({
        size: 'A4',
        layout: 'landscape',
        margin,
        bufferPages: true,
        info: {
          Title: `CEGS Payroll & Bank Register - ${periodLabel || 'Payroll'}`,
          Author: 'Career Experts Global Solutions',
          Subject: `Monthly Staff Payroll & Bank Disbursement Register (${periodLabel || ''})`,
          Keywords: 'CEGS, HRMS, Payroll, Bank Details, Salary Register',
        },
      });

      const buffers = [];
      doc.on('data', (chunk) => buffers.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', (err) => reject(err));

      const pageWidth = doc.page.width; // ~841.89
      const pageHeight = doc.page.height; // ~595.28
      const contentWidth = pageWidth - margin * 2; // ~785.89
      const bottomLimit = pageHeight - margin - 26;

      const navy = '#1E3A8A';
      const dark = '#0F172A';
      const muted = '#64748B';
      const border = '#CBD5E1';
      const lightRow = '#F8FAFC';

      const generatedText = new Date(generatedAt || Date.now()).toLocaleString('en-IN', {
        dateStyle: 'medium',
        timeStyle: 'short',
      });

      const columns = [
        { key: 'sno', label: '#', width: 24, align: 'center' },
        { key: 'empId', label: 'EMP ID', width: 52, align: 'left' },
        { key: 'employee', label: 'Employee Name', width: 118, align: 'left' },
        { key: 'bankName', label: 'Bank Name', width: 100, align: 'left' },
        { key: 'accountNo', label: 'Account Number', width: 98, align: 'left' },
        { key: 'ifsc', label: 'IFSC Code', width: 72, align: 'left' },
        { key: 'basic', label: 'Basic', width: 52, align: 'right' },
        { key: 'allow', label: 'Allow.', width: 42, align: 'right' },
        { key: 'ded', label: 'Deductions', width: 58, align: 'right' },
        { key: 'net', label: 'Net Salary', width: 60, align: 'right' },
        { key: 'payable', label: 'Payable', width: 62, align: 'right' },
        { key: 'status', label: 'Status', width: 47, align: 'center' },
      ];

      // Normalize x positions so columns fill exact contentWidth cleanly
      let curX = margin;
      for (const col of columns) {
        col.x = curX;
        curX += col.width;
      }

      const drawHeaderBanner = (isContinuation = false) => {
        doc.rect(margin, margin, contentWidth, 46).fillAndStroke('#EFF6FF', '#BFDBFE');
        doc
          .fillColor(navy)
          .font('Helvetica-Bold')
          .fontSize(13)
          .text('CAREER EXPERTS GLOBAL SOLUTIONS - PAYROLL & BANK REGISTER', margin + 12, margin + 8, {
            width: contentWidth - 180,
          });
        doc
          .fillColor('#334155')
          .font('Helvetica')
          .fontSize(8.5)
          .text(
            `Payroll Period: ${periodLabel || '-'}${searchQuery ? `   |   Filter: "${searchQuery}"` : ''}${isContinuation ? '   (Continued)' : ''}`,
            margin + 12,
            margin + 27,
            { width: contentWidth - 200 }
          );

        doc
          .fillColor(muted)
          .font('Helvetica')
          .fontSize(8)
          .text(`Generated: ${generatedText}`, margin + contentWidth - 190, margin + 10, {
            width: 178,
            align: 'right',
          });
        doc
          .fillColor(dark)
          .font('Helvetica-Bold')
          .fontSize(8)
          .text('CONFIDENTIAL - SUPER ADMIN', margin + contentWidth - 190, margin + 25, {
            width: 178,
            align: 'right',
          });
      };

      const drawSummaryStrip = (y) => {
        const gap = 10;
        const cardW = (contentWidth - gap * 3) / 4;
        const cards = [
          {
            label: 'TOTAL DISBURSED (PAID)',
            value: fmtRs(summary.totalDisbursed),
            sub: `${summary.paidCount || 0} employees payable`,
            bg: '#ECFDF5',
            stroke: '#A7F3D0',
            valColor: '#047857',
          },
          {
            label: 'WITHHELD (ON HOLD)',
            value: fmtRs(summary.totalHeldAmount),
            sub: `${summary.heldCount || 0} employees held`,
            bg: summary.heldCount > 0 ? '#FEF2F2' : '#F8FAFC',
            stroke: summary.heldCount > 0 ? '#FECACA' : border,
            valColor: summary.heldCount > 0 ? '#DC2626' : '#475569',
          },
          {
            label: 'TOTAL DEDUCTIONS',
            value: fmtRs(summary.totalDeductions),
            sub: `Breach: ${fmtRs(summary.totalAttendancePenalty)} | Leave: ${fmtRs(summary.totalLeaveDeduction)}`,
            bg: '#FFFBEB',
            stroke: '#FDE68A',
            valColor: '#B45309',
          },
          {
            label: 'AVERAGE PAID SALARY',
            value: fmtRs(summary.avgSalary),
            sub: `Gross all staff: ${fmtRs(summary.totalGrossAll)}`,
            bg: '#EFF6FF',
            stroke: '#BFDBFE',
            valColor: navy,
          },
        ];

        cards.forEach((c, idx) => {
          const x = margin + idx * (cardW + gap);
          doc.rect(x, y, cardW, 40).fillAndStroke(c.bg, c.stroke);
          doc.fillColor(muted).font('Helvetica-Bold').fontSize(6.5).text(c.label, x + 8, y + 6, { width: cardW - 16 });
          doc.fillColor(c.valColor).font('Helvetica-Bold').fontSize(11).text(c.value, x + 8, y + 16, { width: cardW - 16 });
          doc.fillColor('#475569').font('Helvetica').fontSize(6.5).text(c.sub, x + 8, y + 29, { width: cardW - 16 });
        });
      };

      const drawTableHeader = (y) => {
        doc.rect(margin, y, contentWidth, 21).fillAndStroke(navy, navy);
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
        for (const col of columns) {
          doc.text(col.label, col.x + 3, y + 6.5, {
            width: col.width - 6,
            align: col.align,
            lineBreak: false,
          });
        }
        return y + 21;
      };

      drawHeaderBanner(false);
      drawSummaryStrip(margin + 54);
      let currentY = drawTableHeader(margin + 102);

      const rowHeight = 25;

      if (rows.length === 0) {
        doc.rect(margin, currentY, contentWidth, 34).fillAndStroke('#FFFFFF', border);
        doc
          .fillColor(muted)
          .font('Helvetica')
          .fontSize(9)
          .text('No payroll records matched the selected period / filter.', margin, currentY + 11, {
            width: contentWidth,
            align: 'center',
          });
        currentY += 34;
      } else {
        rows.forEach((row, idx) => {
          if (currentY + rowHeight > bottomLimit) {
            doc.addPage();
            drawHeaderBanner(true);
            currentY = drawTableHeader(margin + 54);
          }

          const bg = row.isHeld ? '#FEF2F2' : idx % 2 === 0 ? '#FFFFFF' : lightRow;
          doc.rect(margin, currentY, contentWidth, rowHeight).fillAndStroke(bg, '#E2E8F0');

          const yLine1 = currentY + 4.5;
          const yLine2 = currentY + 14.5;

          // S.No
          doc.fillColor(dark).font('Helvetica-Bold').fontSize(7.5).text(String(row.sno), columns[0].x + 2, currentY + 8.5, {
            width: columns[0].width - 4,
            align: 'center',
            lineBreak: false,
          });

          // EMP ID
          doc.fillColor('#334155').font('Helvetica-Bold').fontSize(7.5).text(truncateText(row.employeeId, 11), columns[1].x + 3, currentY + 8.5, {
            width: columns[1].width - 6,
            lineBreak: false,
          });

          // Employee Name + Designation
          doc.fillColor(dark).font('Helvetica-Bold').fontSize(7.8).text(truncateText(row.employeeName, 24), columns[2].x + 3, yLine1, {
            width: columns[2].width - 6,
            lineBreak: false,
          });
          doc.fillColor(muted).font('Helvetica').fontSize(6.5).text(truncateText(row.designation, 26), columns[2].x + 3, yLine2, {
            width: columns[2].width - 6,
            lineBreak: false,
          });

          // Bank Name
          doc.fillColor('#1E293B').font('Helvetica').fontSize(7.5).text(truncateText(row.bankName, 22), columns[3].x + 3, currentY + 8.5, {
            width: columns[3].width - 6,
            lineBreak: false,
          });

          // Account Number
          doc.fillColor(dark).font('Helvetica-Bold').fontSize(7.5).text(truncateText(row.accountNumber, 22), columns[4].x + 3, currentY + 8.5, {
            width: columns[4].width - 6,
            lineBreak: false,
          });

          // IFSC
          doc.fillColor('#334155').font('Helvetica').fontSize(7.5).text(truncateText(row.ifscCode, 14), columns[5].x + 3, currentY + 8.5, {
            width: columns[5].width - 6,
            lineBreak: false,
          });

          // Basic
          doc.fillColor(dark).font('Helvetica').fontSize(7.5).text(fmtRs(row.basic), columns[6].x + 3, currentY + 8.5, {
            width: columns[6].width - 6,
            align: 'right',
            lineBreak: false,
          });

          // Allowances (+OT/Bonus note if any)
          doc.fillColor('#047857').font('Helvetica-Bold').fontSize(7.5).text(fmtRs(row.allowances), columns[7].x + 3, row.overtimeBonus > 0 ? yLine1 : currentY + 8.5, {
            width: columns[7].width - 6,
            align: 'right',
            lineBreak: false,
          });
          if (row.overtimeBonus > 0) {
            doc.fillColor('#2563EB').font('Helvetica').fontSize(6).text(`+${row.overtimeBonus}`, columns[7].x + 3, yLine2, {
              width: columns[7].width - 6,
              align: 'right',
              lineBreak: false,
            });
          }

          // Deductions (+Br / Lv breakdown)
          const hasDedBreakdown = row.attendancePenalty > 0 || row.leaveDeduction > 0;
          doc
            .fillColor(row.deductions > 0 ? '#DC2626' : muted)
            .font(row.deductions > 0 ? 'Helvetica-Bold' : 'Helvetica')
            .fontSize(7.5)
            .text(fmtSignedDed(row.deductions), columns[8].x + 3, hasDedBreakdown ? yLine1 : currentY + 8.5, {
              width: columns[8].width - 6,
              align: 'right',
              lineBreak: false,
            });
          if (hasDedBreakdown) {
            doc.fillColor('#64748B').font('Helvetica').fontSize(5.8).text(
              `B:${row.attendancePenalty} L:${row.leaveDeduction}`,
              columns[8].x + 3,
              yLine2,
              { width: columns[8].width - 6, align: 'right', lineBreak: false }
            );
          }

          // Net Salary
          doc
            .fillColor(row.isHeld ? muted : dark)
            .font('Helvetica-Bold')
            .fontSize(7.8)
            .text(fmtRs(row.net), columns[9].x + 3, currentY + 8.5, {
              width: columns[9].width - 6,
              align: 'right',
              lineBreak: false,
            });

          // Payable Transfer
          if (row.isHeld) {
            doc.fillColor('#DC2626').font('Helvetica-Bold').fontSize(7).text('WITHHELD', columns[10].x + 3, yLine1, {
              width: columns[10].width - 6,
              align: 'right',
              lineBreak: false,
            });
            doc.fillColor('#991B1B').font('Helvetica').fontSize(6.2).text('Rs. 0', columns[10].x + 3, yLine2, {
              width: columns[10].width - 6,
              align: 'right',
              lineBreak: false,
            });
          } else {
            doc.fillColor('#047857').font('Helvetica-Bold').fontSize(7.8).text(fmtRs(row.payableNet), columns[10].x + 3, currentY + 8.5, {
              width: columns[10].width - 6,
              align: 'right',
              lineBreak: false,
            });
          }

          // Status
          const statusColor = row.isHeld ? '#DC2626' : row.statusRaw === 'processed' ? '#047857' : '#B45309';
          doc.fillColor(statusColor).font('Helvetica-Bold').fontSize(6.8).text(row.statusLabel, columns[11].x + 2, currentY + 9, {
            width: columns[11].width - 4,
            align: 'center',
            lineBreak: false,
          });

          currentY += rowHeight;
        });

        // Totals Row
        const totalsHeight = 23;
        if (currentY + totalsHeight > bottomLimit) {
          doc.addPage();
          drawHeaderBanner(true);
          currentY = drawTableHeader(margin + 54);
        }

        doc.rect(margin, currentY, contentWidth, totalsHeight).fillAndStroke('#E0F2FE', '#0284C7');
        doc
          .fillColor(navy)
          .font('Helvetica-Bold')
          .fontSize(8)
          .text(`TOTAL (${summary.totalRecords || rows.length} STAFF)`, columns[1].x + 3, currentY + 7.5, {
            width: columns[1].width + columns[2].width + columns[3].width - 6,
            lineBreak: false,
          });
        doc.text(fmtRs(summary.totalBasic), columns[6].x + 3, currentY + 7.5, {
          width: columns[6].width - 6,
          align: 'right',
          lineBreak: false,
        });
        doc.text(fmtRs(summary.totalAllowances), columns[7].x + 3, currentY + 7.5, {
          width: columns[7].width - 6,
          align: 'right',
          lineBreak: false,
        });
        doc.fillColor('#DC2626').text(fmtSignedDed(summary.totalDeductions), columns[8].x + 3, currentY + 7.5, {
          width: columns[8].width - 6,
          align: 'right',
          lineBreak: false,
        });
        doc.fillColor(dark).text(fmtRs(summary.totalGrossAll), columns[9].x + 3, currentY + 7.5, {
          width: columns[9].width - 6,
          align: 'right',
          lineBreak: false,
        });
        doc.fillColor('#047857').text(fmtRs(summary.totalDisbursed), columns[10].x + 3, currentY + 7.5, {
          width: columns[10].width - 6,
          align: 'right',
          lineBreak: false,
        });
        doc.fillColor(navy).fontSize(6.8).text(`${summary.paidCount || 0}P / ${summary.heldCount || 0}H`, columns[11].x + 2, currentY + 8, {
          width: columns[11].width - 4,
          align: 'center',
          lineBreak: false,
        });
      }

      // Page footers across all generated pages
      const range = doc.bufferedPageRange();
      for (let i = 0; i < range.count; i++) {
        doc.switchToPage(i);
        doc
          .fillColor(muted)
          .font('Helvetica')
          .fontSize(7)
          .text(
            'Career Experts Global Solutions - Payroll & Bank Register (B = Attendance Breach Cut, L = Unpaid Leave/Absence Cut)',
            margin,
            pageHeight - margin - 12,
            { width: contentWidth - 100 }
          );
        doc
          .fillColor(muted)
          .font('Helvetica-Bold')
          .fontSize(7)
          .text(`Page ${i + 1} of ${range.count}`, margin + contentWidth - 95, pageHeight - margin - 12, {
            width: 95,
            align: 'right',
          });
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
