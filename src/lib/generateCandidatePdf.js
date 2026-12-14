import PDFDocument from 'pdfkit';
import { buildCandidateFilterSummaryText } from '@/lib/candidate-export';

export const CANDIDATE_PDF_MAX_ROWS = 1500;

function safeAscii(val, maxLen = 40) {
  const s = String(val ?? '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return '-';
  return s.length > maxLen ? `${s.slice(0, maxLen - 2)}..` : s;
}

/**
 * Renders filtered candidate records as a Landscape A4 PDF register.
 */
export function generateCandidatePdfBuffer(rows = [], filters = {}) {
  return new Promise((resolve, reject) => {
    try {
      const margin = 24;
      const doc = new PDFDocument({
        size: 'A4',
        layout: 'landscape',
        margin,
        bufferPages: true,
        info: {
          Title: 'CEGS Candidate Data Export',
          Author: 'Career Experts Global Solutions',
          Subject: 'Filtered Candidate Recruitment Register',
          Keywords: 'CEGS, HRMS, Candidates, Recruitment, Export',
        },
      });

      const buffers = [];
      doc.on('data', (chunk) => buffers.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(buffers)));
      doc.on('error', (err) => reject(err));

      const pageWidth = doc.page.width; // ~841.89
      const pageHeight = doc.page.height; // ~595.28
      const contentWidth = pageWidth - margin * 2; // ~793.89
      const bottomLimit = pageHeight - margin - 22;

      const navy = '#1E3A8A';
      const dark = '#0F172A';
      const muted = '#64748B';
      const border = '#CBD5E1';

      const generatedText = new Date().toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'short',
      });
      const filterText = safeAscii(buildCandidateFilterSummaryText(filters), 140);

      const columns = [
        { key: 'slNo', label: '#', width: 26, align: 'center' },
        { key: 'date', label: 'Date', width: 56, align: 'left' },
        { key: 'name', label: 'Candidate Name', width: 108, align: 'left' },
        { key: 'number', label: 'Phone', width: 68, align: 'left' },
        { key: 'languages', label: 'Languages', width: 92, align: 'left' },
        { key: 'qualExp', label: 'Qual / Exp', width: 78, align: 'left' },
        { key: 'location', label: 'Location', width: 72, align: 'left' },
        { key: 'company', label: 'Company', width: 74, align: 'left' },
        { key: 'statusResp', label: 'Call Status & Response', width: 122, align: 'left' },
        { key: 'stage', label: 'Stage', width: 54, align: 'left' },
        { key: 'employee', label: 'Recruiter', width: 43, align: 'left' },
      ];

      // Scale widths cleanly to fill exact contentWidth
      const totalColW = columns.reduce((s, c) => s + c.width, 0);
      let curX = margin;
      for (const col of columns) {
        col.width = Math.floor((col.width / totalColW) * contentWidth);
        col.x = curX;
        curX += col.width;
      }
      columns[columns.length - 1].width += margin + contentWidth - curX;

      const drawHeaderBanner = (isContinuation = false) => {
        doc.rect(margin, margin, contentWidth, 44).fillAndStroke('#EFF6FF', '#BFDBFE');
        doc
          .fillColor(navy)
          .font('Helvetica-Bold')
          .fontSize(12.5)
          .text(
            isContinuation
              ? 'CAREER EXPERTS GLOBAL SOLUTIONS - CANDIDATE DATA EXPORT (CONT.)'
              : 'CAREER EXPERTS GLOBAL SOLUTIONS - CANDIDATE DATA EXPORT',
            margin + 10,
            margin + 7,
            { width: contentWidth - 190 }
          );
        doc
          .fillColor('#334155')
          .font('Helvetica')
          .fontSize(7.5)
          .text(`Filters: ${filterText}`, margin + 10, margin + 25, {
            width: contentWidth - 20,
            ellipsis: true,
          });
        doc
          .fillColor('#475569')
          .font('Helvetica-Bold')
          .fontSize(8)
          .text(`Total: ${rows.length.toLocaleString('en-IN')} | ${generatedText}`, margin + contentWidth - 180, margin + 9, {
            width: 170,
            align: 'right',
          });
      };

      const drawTableHeader = (y) => {
        const h = 20;
        doc.rect(margin, y, contentWidth, h).fill('#1E293B');
        doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5);
        for (const col of columns) {
          doc.text(col.label, col.x + 3, y + 6, {
            width: col.width - 6,
            align: col.align,
            ellipsis: true,
          });
        }
        return y + h;
      };

      drawHeaderBanner(false);
      let currentY = drawTableHeader(margin + 52);

      const rowHeight = 20;
      for (let idx = 0; idx < rows.length; idx++) {
        if (currentY + rowHeight > bottomLimit) {
          doc.addPage();
          drawHeaderBanner(true);
          currentY = drawTableHeader(margin + 52);
        }

        const r = rows[idx];
        const bg = idx % 2 === 0 ? '#FFFFFF' : '#F8FAFC';
        doc.rect(margin, currentY, contentWidth, rowHeight).fill(bg);
        doc
          .moveTo(margin, currentY + rowHeight)
          .lineTo(margin + contentWidth, currentY + rowHeight)
          .strokeColor(border)
          .lineWidth(0.35)
          .stroke();

        const qualExpText = r.experience > 0 ? `${r.qualification} (${r.experience}y)` : r.qualification;
        const statusRespText = `${r.callStatus}${r.response && r.response !== '-' ? ` | ${r.response}` : ''}`;

        const cells = {
          slNo: String(r.slNo),
          date: safeAscii(r.date, 12),
          name: safeAscii(r.name, 22),
          number: safeAscii(r.number, 15),
          languages: safeAscii(r.languages, 20),
          qualExp: safeAscii(qualExpText, 18),
          location: safeAscii(r.location, 16),
          company: safeAscii(r.company, 16),
          statusResp: safeAscii(statusRespText, 28),
          stage: safeAscii(r.stage, 12),
          employee: safeAscii(r.employee, 11),
        };

        doc.font('Helvetica').fontSize(7).fillColor(dark);
        for (const col of columns) {
          if (col.key === 'name' || col.key === 'slNo') {
            doc.font('Helvetica-Bold').fillColor(dark);
          } else if (col.key === 'stage') {
            doc.font('Helvetica-Bold').fillColor(navy);
          } else {
            doc.font('Helvetica').fillColor('#334155');
          }
          doc.text(cells[col.key] || '-', col.x + 3, currentY + 6, {
            width: col.width - 6,
            align: col.align,
            ellipsis: true,
          });
        }

        currentY += rowHeight;
      }

      if (rows.length === 0) {
        doc
          .fillColor(muted)
          .font('Helvetica')
          .fontSize(10)
          .text('No candidate records matched the selected filters.', margin, currentY + 24, {
            width: contentWidth,
            align: 'center',
          });
      }

      const range = doc.bufferedPageRange();
      for (let i = 0; i < range.count; i++) {
        doc.switchToPage(range.start + i);
        doc
          .fillColor(muted)
          .font('Helvetica')
          .fontSize(7.5)
          .text(
            `Career Experts Global Solutions - Confidential Candidate Export (HR & Super Admin Only)   |   Page ${i + 1} of ${range.count}`,
            margin,
            pageHeight - margin - 14,
            { width: contentWidth, align: 'center' }
          );
      }

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
