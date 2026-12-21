'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Download,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Eye,
  FileCheck,
  Building,
  Calendar,
  X,
  Clock,
  Layers,
  ArrowRight,
} from 'lucide-react';
import {
  inr,
  extractMonthKey,
  getCurrentMonthKey,
  formatMonthLabel,
  sortItemsByCurrentMonthFirst,
} from '@/lib/finance-data';
import { extractClearedInvoicesFromApi } from '@/lib/client-invoice-rules';
import { AnimatedNumber, PresenceBanner } from '@/components/motion';

export function BillClearedSection({
  apiInvoices = null,
  onNavigateToPayments,
  onRefresh,
  onPreviewInvoice,
  onDownloadPdf,
}) {
  const [clearedInvoices, setClearedInvoices] = useState(() => extractClearedInvoicesFromApi(apiInvoices || []));

  // Sync cleanly from Payments & Invoices API data (deduplicated, zero workbook seed data)
  useEffect(() => {
    if (Array.isArray(apiInvoices)) {
      setClearedInvoices(extractClearedInvoicesFromApi(apiInvoices));
      return;
    }
    const token =
      typeof window !== 'undefined'
        ? localStorage.getItem('cegs_token') || localStorage.getItem('cegs_auth_token') || localStorage.getItem('token')
        : null;
    fetch('/api/client-invoices', {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    })
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (Array.isArray(data)) {
          setClearedInvoices(extractClearedInvoicesFromApi(data));
        }
      })
      .catch(() => { });
  }, [apiInvoices]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleUpdate = () => {
      if (onRefresh) {
        onRefresh();
      } else {
        const token =
          localStorage.getItem('cegs_token') || localStorage.getItem('cegs_auth_token') || localStorage.getItem('token');
        fetch('/api/client-invoices', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        })
          .then((res) => (res.ok ? res.json() : []))
          .then((data) => {
            if (Array.isArray(data)) setClearedInvoices(extractClearedInvoicesFromApi(data));
          })
          .catch(() => { });
      }
    };
    window.addEventListener('finance_storage_update', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('finance_storage_update', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, [onRefresh]);

  // Search & Filter
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClient, setSelectedClient] = useState('ALL');
  const [selectedGstStatus, setSelectedGstStatus] = useState('ALL');
  const [selectedMonth, setSelectedMonth] = useState('ALL');

  // Pagination
  const [currentPage, setCurrentPage] = useState(1);
  const pageSize = 15;

  // Modals & Inspection
  const [duplicateInspectGroup, setDuplicateInspectGroup] = useState(null);
  const [viewInvoice, setViewInvoice] = useState(null);

  // Toast
  const [toastMsg, setToastMsg] = useState('');
  const triggerToast = (msg) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(''), 3500);
  };

  // Invoices are deduplicated directly from Payments & Invoices
  const duplicateGroups = useMemo(() => [], []);

  // Client Options
  const clientOptions = useMemo(() => {
    const set = new Set();
    clearedInvoices.forEach((inv) => inv.client && set.add(inv.client));
    return Array.from(set).sort();
  }, [clearedInvoices]);

  // Available Months for Monthly Filter (Current Month included)
  const availableMonths = useMemo(() => {
    const set = new Set();
    const curKey = getCurrentMonthKey();
    set.add(curKey);
    clearedInvoices.forEach((inv) => {
      const k = extractMonthKey(inv.clearedDate || inv.invoiceDate);
      if (k) set.add(k);
    });
    return Array.from(set).sort().reverse();
  }, [clearedInvoices]);

  // Filtered Cleared Invoices (Current Month entries shown first)
  const filteredInvoices = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const list = clearedInvoices.filter((inv) => {
      const matchSearch =
        !q ||
        inv.invoiceNo?.toLowerCase().includes(q) ||
        inv.client?.toLowerCase().includes(q) ||
        inv.projectMilestone?.toLowerCase().includes(q) ||
        inv.paymentReference?.toLowerCase().includes(q) ||
        inv.remarks?.toLowerCase().includes(q);
      const matchClient = selectedClient === 'ALL' || inv.client?.toLowerCase() === selectedClient.toLowerCase();
      const matchGst = selectedGstStatus === 'ALL' || inv.gstStatus?.toLowerCase() === selectedGstStatus.toLowerCase();
      const invMonth = extractMonthKey(inv.clearedDate || inv.invoiceDate);
      const matchMonth = selectedMonth === 'ALL' || invMonth === selectedMonth;
      return matchSearch && matchClient && matchGst && matchMonth;
    });

    return sortItemsByCurrentMonthFirst(list, (inv) => inv.clearedDate || inv.invoiceDate);
  }, [clearedInvoices, searchQuery, selectedClient, selectedGstStatus, selectedMonth]);

  // Summary Metrics (exact values from Payments & Invoices)
  const metrics = useMemo(() => {
    const count = clearedInvoices.length;
    const totalBasic = clearedInvoices.reduce((s, i) => s + (Number(i.basicAmount) || 0), 0);
    const totalGst = clearedInvoices.reduce((s, i) => s + (Number(i.gstAmount) || 0), 0);
    const totalValue = clearedInvoices.reduce((s, i) => s + (Number(i.totalInvoiceValue) || 0), 0);
    const totalReceived = clearedInvoices.reduce((s, i) => s + (Number(i.amountReceived) || 0), 0);
    const gstReconciledCount = clearedInvoices.filter((i) => i.gstStatus === 'Reconciled' || i.gstStatus === 'Raised').length;

    return { count, totalBasic, totalGst, totalValue, totalReceived, gstReconciledCount };
  }, [clearedInvoices]);

  // Pagination Slice
  const totalPages = Math.ceil(filteredInvoices.length / pageSize) || 1;
  const pagedItems = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredInvoices.slice(start, start + pageSize);
  }, [filteredInvoices, currentPage, pageSize]);

  // Export to CSV
  const handleExportCsv = () => {
    if (!filteredInvoices.length) return triggerToast('No records to export');
    const rows = filteredInvoices.map((inv) => ({
      'Invoice No': inv.invoiceNo,
      Client: inv.client,
      'Project / Milestone': inv.projectMilestone || '',
      'Invoice Date': inv.invoiceDate,
      Seats: inv.candidateCount,
      'Basic Amount': inv.basicAmount,
      'GST (18%)': inv.gstAmount,
      'Invoice Total': inv.totalInvoiceValue,
      'Amount Paid': inv.amountReceived,
      'Cleared Date': inv.clearedDate,
      'Payment Reference': inv.paymentReference || '',
      'GST Status': inv.gstStatus || '',
      'Cleared By': inv.clearedBy || 'Finance Operations',
      Remarks: inv.remarks || '',
    }));

    const headers = Object.keys(rows[0]);
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((r) => headers.map((h) => `"${String(r[h] || '').replace(/"/g, '""')}"`).join(','))].join(
        '\n'
      );
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `CEGS_Bills_Cleared_${new Date().toISOString().slice(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    triggerToast('Exported Cleared Invoices CSV successfully!');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* TOAST FEEDBACK */}
      {toastMsg && (
        <div
          style={{
            position: 'fixed',
            bottom: 24,
            right: 24,
            zIndex: 9999,
            backgroundColor: '#0F172A',
            color: '#FFFFFF',
            padding: '12px 20px',
            borderRadius: 12,
            boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
            fontSize: 13.5,
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <CheckCircle2 size={18} color="#10B981" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* HEADER & CONTROLS */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <h2 style={{ fontSize: 22, fontWeight: 800, color: '#0F172A', margin: 0 }}>
              Bill Cleared — Verifiable Paid &amp; Settled Register
            </h2>
            <span
              style={{
                fontSize: 11,
                fontWeight: 800,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                padding: '4px 10px',
                borderRadius: 99,
                background: '#DCFCE7',
                color: '#15803D',
              }}
            >
              Section 3 (Cleared)
            </span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 13, color: '#64748B' }}>
            Permanent audit register of fully reconciled client receipts, GST remittances, and TDS credit acknowledgments.
          </p>
        </div>

        {/* ACTIONS */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {/* DUPLICATE DETECTOR BADGE (Section 6 Requirement) */}
          {duplicateGroups.length > 0 && (
            <button
              onClick={() => setDuplicateInspectGroup(duplicateGroups[0])}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '8px 14px',
                borderRadius: 12,
                border: '1px solid #FCD34D',
                background: '#FFFBEB',
                color: '#92400E',
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              <AlertTriangle size={15} color="#D97706" />
              <span>{duplicateGroups.length} Suspected Duplicates Detected</span>
            </button>
          )}

          <button
            onClick={handleExportCsv}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              padding: '8px 14px',
              borderRadius: 12,
              border: '1px solid #CBD5E1',
              background: '#FFFFFF',
              color: '#334155',
              fontSize: 12.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <Download size={14} />
            <span>Export CSV</span>
          </button>
        </div>
      </div>

      {/* SUMMARY KPI CARDS (Section 6 Requirements) */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 14,
        }}
      >
        {/* CARD 1: Number of Cleared Invoices */}
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: 16,
            padding: '16px 20px',
            border: '1px solid #E2E8F0',
            boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: '#64748B' }}>Cleared Invoices</div>
          <div style={{ fontSize: 28, fontWeight: 800, color: '#0F172A', marginTop: 4 }}><AnimatedNumber value={metrics.count} useLocale={false} /></div>
          <div style={{ fontSize: 11.5, color: '#059669', fontWeight: 600, marginTop: 4 }}>
            Paid in Payments &amp; Invoices
          </div>
        </div>

        {/* CARD 2: Total Basic */}
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: 16,
            padding: '16px 20px',
            border: '1px solid #E2E8F0',
            boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: '#64748B' }}>Total Basic Amount</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: '#2563EB', marginTop: 4 }}>
            <AnimatedNumber value={Math.round(Number(metrics.totalBasic) || 0)} prefix="₹" />
          </div>
          <div style={{ fontSize: 11.5, color: '#2563EB', fontWeight: 600, marginTop: 4 }}>
            Pre-GST seat billing value
          </div>
        </div>

        {/* CARD 3: Total GST */}
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: 16,
            padding: '16px 20px',
            border: '1px solid #E2E8F0',
            boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: '#64748B' }}>Total GST (18%)</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: '#7C3AED', marginTop: 4 }}>
            <AnimatedNumber value={Math.round(Number(metrics.totalGst) || 0)} prefix="₹" />
          </div>
          <div style={{ fontSize: 11.5, color: '#7C3AED', fontWeight: 600, marginTop: 4 }}>
            CGST + SGST (9% + 9%)
          </div>
        </div>

        {/* CARD 4: Total Invoice Value Cleared */}
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: 16,
            padding: '16px 20px',
            border: '1px solid #E2E8F0',
            boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: '#64748B' }}>Total Invoice Cleared</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: '#059669', marginTop: 4 }}>
            <AnimatedNumber value={Math.round(Number(metrics.totalValue) || 0)} prefix="₹" />
          </div>
          <div style={{ fontSize: 11.5, color: '#059669', fontWeight: 600, marginTop: 4 }}>
            Matches Payments &amp; Invoices ({inr(metrics.totalReceived)} received)
          </div>
        </div>

        {/* CARD 5: GST Reconciled */}
        <div
          style={{
            background: '#FFFFFF',
            borderRadius: 16,
            padding: '16px 20px',
            border: '1px solid #E2E8F0',
            boxShadow: '0 2px 8px rgba(0,0,0,0.02)',
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: '#64748B' }}>GST Reconciled</div>
          <div style={{ fontSize: 26, fontWeight: 800, color: '#D97706', marginTop: 4 }}>
            <AnimatedNumber value={metrics.gstReconciledCount} useLocale={false} /> Invoices
          </div>
          <div style={{ fontSize: 11.5, color: '#D97706', fontWeight: 600, marginTop: 4 }}>
            Form GST INV-1 verified
          </div>
        </div>
      </div>

      {/* DUPLICATE DETECTION WARNING BANNER (Section 6) */}
      {duplicateGroups.length > 0 && (
        <div
          style={{
            background: '#FFFBEB',
            border: '1px solid #FDE68A',
            borderRadius: 14,
            padding: '12px 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            fontSize: 12.5,
            color: '#92400E',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <AlertTriangle size={18} color="#D97706" style={{ flexShrink: 0 }} />
            <div>
              <strong>Audited Duplicate Invoices in Historical Workbook:</strong> Found{' '}
              {duplicateGroups.map((d) => `${d.client} (${d.invoiceNo})`).join(', ')}. In accordance with business rules,
              these are preserved without silent deletion and flagged for audit verification.
            </div>
          </div>
          <button
            onClick={() => setDuplicateInspectGroup(duplicateGroups[0])}
            style={{
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid #F59E0B',
              background: '#FFFFFF',
              color: '#B45309',
              fontWeight: 700,
              fontSize: 11.5,
              cursor: 'pointer',
            }}
          >
            Inspect Comparison Modal
          </button>
        </div>
      )}

      {/* SEARCH AND FILTERS BAR */}
      <div
        style={{
          background: '#FFFFFF',
          borderRadius: 16,
          padding: '14px 18px',
          border: '1px solid #E2E8F0',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          gap: 12,
        }}
      >
        <div
          style={{
            flex: '1 1 240px',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            background: '#F8FAFC',
            border: '1px solid #E2E8F0',
            borderRadius: 10,
            padding: '8px 12px',
          }}
        >
          <Search size={16} color="#94A3B8" />
          <input
            type="text"
            placeholder="Search cleared invoice number, client, UTR reference..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setCurrentPage(1);
            }}
            style={{
              border: 'none',
              background: 'transparent',
              outline: 'none',
              fontSize: 13,
              width: '100%',
              color: '#0F172A',
            }}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#64748B' }}>Client:</span>
          <select
            value={selectedClient}
            onChange={(e) => {
              setSelectedClient(e.target.value);
              setCurrentPage(1);
            }}
            style={{
              padding: '7px 12px',
              borderRadius: 10,
              border: '1px solid #CBD5E1',
              fontSize: 12.5,
              background: '#FFFFFF',
              color: '#0F172A',
              fontWeight: 600,
            }}
          >
            <option value="ALL">All Clients ({clientOptions.length})</option>
            {clientOptions.map((cl) => (
              <option key={cl} value={cl}>
                {cl}
              </option>
            ))}
          </select>
        </div>

        {/* Month Filter */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#64748B' }}>Month:</span>
          <select
            value={selectedMonth}
            onChange={(e) => {
              setSelectedMonth(e.target.value);
              setCurrentPage(1);
            }}
            style={{
              padding: '7px 12px',
              borderRadius: 10,
              border: '1px solid #CBD5E1',
              fontSize: 12.5,
              background: '#FFFFFF',
              color: '#0F172A',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            <option value="ALL">All Months</option>
            {availableMonths.map((m) => (
              <option key={m} value={m}>
                {formatMonthLabel(m)} {m === getCurrentMonthKey() ? '• Current' : ''}
              </option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: '#64748B' }}>GST Reconciliation:</span>
          <select
            value={selectedGstStatus}
            onChange={(e) => {
              setSelectedGstStatus(e.target.value);
              setCurrentPage(1);
            }}
            style={{
              padding: '7px 12px',
              borderRadius: 10,
              border: '1px solid #CBD5E1',
              fontSize: 12.5,
              background: '#FFFFFF',
              color: '#0F172A',
              fontWeight: 600,
            }}
          >
            <option value="ALL">All Statuses</option>
            <option value="Reconciled">Reconciled</option>
            <option value="Raised">Raised</option>
          </select>
        </div>

        {(searchQuery || selectedClient !== 'ALL' || selectedGstStatus !== 'ALL' || selectedMonth !== 'ALL') && (
          <button
            onClick={() => {
              setSearchQuery('');
              setSelectedClient('ALL');
              setSelectedGstStatus('ALL');
              setSelectedMonth('ALL');
              setCurrentPage(1);
            }}
            style={{
              padding: '6px 12px',
              borderRadius: 8,
              border: '1px solid #E2E8F0',
              background: '#F1F5F9',
              color: '#475569',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            Clear Filters
          </button>
        )}
      </div>

      {/* DATA TABLE */}
      <div
        style={{
          background: '#FFFFFF',
          borderRadius: 16,
          border: '1px solid #E2E8F0',
          boxShadow: '0 2px 10px rgba(0,0,0,0.02)',
          overflow: 'hidden',
        }}
      >
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: 12.5 }}>
            <thead>
              <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569', fontWeight: 700, whiteSpace: 'nowrap' }}>
                <th style={{ padding: '12px 14px' }}>INVOICE NO</th>
                <th style={{ padding: '12px 14px' }}>CLIENT &amp; PROJECT MILESTONE</th>
                <th style={{ padding: '12px 14px' }}>INVOICE DATE</th>
                <th className="th-num" style={{ padding: '12px 14px' }}>SEATS</th>
                <th className="th-num" style={{ padding: '12px 14px' }}>BASIC AMOUNT</th>
                <th className="th-num" style={{ padding: '12px 14px' }}>GST @ 18%</th>
                <th className="th-num" style={{ padding: '12px 14px' }}>INVOICE TOTAL</th>
                <th className="th-num" style={{ padding: '12px 14px' }}>AMOUNT PAID</th>
                <th style={{ padding: '12px 14px' }}>CLEARING DATE</th>
                <th style={{ padding: '12px 14px' }}>PAYMENT REF / UTR</th>
                <th style={{ padding: '12px 14px' }}>GST STATUS</th>
                <th style={{ padding: '12px 14px', textAlign: 'center' }}>ACTIONS</th>
              </tr>
            </thead>
            <tbody>
              {pagedItems.length === 0 ? (
                <tr>
                  <td colSpan={12} style={{ padding: 40, textAlign: 'center', color: '#64748B' }}>
                    No cleared invoices found.
                  </td>
                </tr>
              ) : (
                pagedItems.map((inv, idx) => {
                  const isSuspectedDuplicate = duplicateGroups.some((d) => d.items.some((item) => item.id === inv.id));

                  return (
                    <tr
                      key={inv.id || idx}
                      style={{
                        borderBottom: '1px solid #F1F5F9',
                        background: isSuspectedDuplicate ? '#FFFBEB' : idx % 2 === 0 ? '#FFFFFF' : '#FAFCFF',
                      }}
                    >
                      <td style={{ padding: '10px 14px', fontWeight: 800, color: '#0F172A', whiteSpace: 'nowrap' }}>
                        {inv.invoiceNo}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <div style={{ fontWeight: 700, color: '#0F172A' }}>{inv.client}</div>
                        {inv.projectMilestone && (
                          <div style={{ fontSize: 11.5, color: '#475569', marginTop: 2 }}>{inv.projectMilestone}</div>
                        )}
                      </td>
                      <td style={{ padding: '10px 14px', color: '#475569', whiteSpace: 'nowrap' }}>{inv.invoiceDate}</td>
                      <td className="td-num" style={{ padding: '10px 14px', fontWeight: 700, color: '#0F172A' }}>
                        {inv.candidateCount} {inv.candidateCount === 1 ? 'Seat' : 'Seats'}
                      </td>
                      <td className="td-num" style={{ padding: '10px 14px', fontWeight: 700, color: '#2563EB' }}>{inr(inv.basicAmount)}</td>
                      <td className="td-num" style={{ padding: '10px 14px', color: '#64748B' }}>{inr(inv.gstAmount)}</td>
                      <td className="td-num" style={{ padding: '10px 14px', fontWeight: 800, color: '#059669' }}>
                        {inr(inv.totalInvoiceValue)}
                      </td>
                      <td className="td-num" style={{ padding: '10px 14px', fontWeight: 800, color: '#0F172A' }}>
                        {inr(inv.amountReceived)}
                      </td>
                      <td style={{ padding: '10px 14px', color: '#475569', whiteSpace: 'nowrap' }}>
                        {inv.clearedDate || inv.invoiceDate}
                      </td>
                      <td style={{ padding: '10px 14px', fontFamily: 'monospace', fontSize: 11.5, color: '#334155' }}>
                        {inv.paymentReference || 'BANK-SETTLED'}
                      </td>
                      <td style={{ padding: '10px 14px' }}>
                        <span
                          style={{
                            padding: '2px 8px',
                            borderRadius: 99,
                            fontSize: 11,
                            fontWeight: 700,
                            background: '#DCFCE7',
                            color: '#15803D',
                          }}
                        >
                          {inv.gstStatus || 'Reconciled'}
                        </span>
                      </td>
                      <td style={{ padding: '10px 14px', textAlign: 'center', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <button
                            onClick={() =>
                              onPreviewInvoice ? onPreviewInvoice(inv.rawInvoice || inv) : setViewInvoice(inv)
                            }
                            title="Preview Official Invoice"
                            style={{
                              padding: '4px 8px',
                              borderRadius: 6,
                              border: '1px solid #CBD5E1',
                              background: '#FFFFFF',
                              color: '#334155',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                            }}
                          >
                            <Eye size={13} />
                          </button>
                          {onDownloadPdf && (
                            <button
                              onClick={() => onDownloadPdf(inv.rawInvoice || inv)}
                              title="Download Invoice PDF"
                              style={{
                                padding: '4px 8px',
                                borderRadius: 6,
                                border: '1px solid #CBD5E1',
                                background: '#FFFFFF',
                                color: '#334155',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                              }}
                            >
                              <Download size={13} />
                            </button>
                          )}
                          {onNavigateToPayments && (
                            <button
                              onClick={() => onNavigateToPayments(inv)}
                              title="View in Payments & Invoices"
                              style={{
                                padding: '4px 8px',
                                borderRadius: 6,
                                border: '1px solid #93C5FD',
                                background: '#EFF6FF',
                                color: '#1D4ED8',
                                cursor: 'pointer',
                                fontSize: 11,
                                fontWeight: 700,
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 3,
                              }}
                            >
                              <span>Invoices</span>
                              <ArrowRight size={11} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* PAGINATION FOOTER */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '12px 18px',
            borderTop: '1px solid #E2E8F0',
            background: '#F8FAFC',
            fontSize: 12.5,
            color: '#64748B',
          }}
        >
          <div>
            Showing {(currentPage - 1) * pageSize + 1} to {Math.min(currentPage * pageSize, filteredInvoices.length)} of{' '}
            {filteredInvoices.length} records
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              style={{
                padding: '5px 12px',
                borderRadius: 8,
                border: '1px solid #CBD5E1',
                background: '#FFFFFF',
                color: currentPage === 1 ? '#94A3B8' : '#334155',
                fontSize: 12,
                fontWeight: 600,
                cursor: currentPage === 1 ? 'not-allowed' : 'pointer',
              }}
            >
              Previous
            </button>
            <span style={{ padding: '5px 10px', fontWeight: 700, color: '#0F172A' }}>
              Page {currentPage} of {totalPages}
            </span>
            <button
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              style={{
                padding: '5px 12px',
                borderRadius: 8,
                border: '1px solid #CBD5E1',
                background: '#FFFFFF',
                color: currentPage === totalPages ? '#94A3B8' : '#334155',
                fontSize: 12,
                fontWeight: 600,
                cursor: currentPage === totalPages ? 'not-allowed' : 'pointer',
              }}
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* MODAL: DUPLICATE COMPARISON & AUDIT INSPECTOR (Section 6 Requirement) */}
      {duplicateInspectGroup && (
        <div
          className="modal-backdrop-safe"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: 20,
          }}
        >
          <div
            className="modal-scroll-card"
            style={{
              background: '#FFFFFF',
              borderRadius: 20,
              width: '100%',
              maxWidth: 750,
              boxShadow: '0 20px 40px rgba(0,0,0,0.25)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                padding: '16px 20px',
                borderBottom: '1px solid #E2E8F0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: '#F8FAFC',
              }}
            >
              <div>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
                  Audited Duplicate Invoice Inspector
                </h3>
                <span style={{ fontSize: 12, color: '#64748B' }}>
                  Client: {duplicateInspectGroup.client} · Invoice: {duplicateInspectGroup.invoiceNo} (Found {duplicateInspectGroup.count} instances)
                </span>
              </div>
              <button
                onClick={() => setDuplicateInspectGroup(null)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#64748B' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: 20 }}>
              <div
                style={{
                  background: '#FFFBEB',
                  border: '1px solid #FDE68A',
                  borderRadius: 12,
                  padding: 14,
                  fontSize: 13,
                  color: '#92400E',
                  marginBottom: 16,
                  display: 'flex',
                  gap: 10,
                }}
              >
                <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <strong>Duplicate Prevention Rule:</strong> These rows appear repeatedly in the source workbook (e.g.
                  rows 86-87 and rows 92-95 in sheet Bills cleared). The system preserves all entries for historical
                  accuracy and transparency rather than deleting records automatically.
                </div>
              </div>

              <div style={{ overflowX: 'auto', WebkitOverflowScrolling: 'touch' }}>
                <table style={{ width: '100%', minWidth: 540, borderCollapse: 'collapse', textAlign: 'left', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: '#F1F5F9', borderBottom: '1px solid #E2E8F0', color: '#475569', fontWeight: 700 }}>
                      <th style={{ padding: '8px 10px' }}>INSTANCE #</th>
                      <th style={{ padding: '8px 10px' }}>INVOICE NO</th>
                      <th style={{ padding: '8px 10px' }}>DATE</th>
                      <th style={{ padding: '8px 10px' }}>SEATS</th>
                      <th className="th-num" style={{ padding: '8px 10px' }}>BI</th>
                      <th className="th-num" style={{ padding: '8px 10px' }}>AI</th>
                      <th style={{ padding: '8px 10px' }}>STATUS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {duplicateInspectGroup.items.map((item, idx) => (
                      <tr key={idx} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '8px 10px', fontWeight: 700, color: '#64748B' }}>Row Entry #{idx + 1}</td>
                        <td style={{ padding: '8px 10px', fontWeight: 800, color: '#0F172A' }}>{item.invoiceNo}</td>
                        <td style={{ padding: '8px 10px', color: '#334155' }}>{item.invoiceDate}</td>
                        <td style={{ padding: '8px 10px', fontWeight: 700 }}>{item.candidateCount} Seats</td>
                        <td className="td-num" style={{ padding: '8px 10px', fontWeight: 700, color: '#059669' }}>{inr(item.bi)}</td>
                        <td className="td-num" style={{ padding: '8px 10px', fontWeight: 700, color: '#7C3AED' }}>{inr(item.ai)}</td>
                        <td style={{ padding: '8px 10px', color: '#0F766E' }}>{item.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 20 }}>
                <button
                  onClick={() => setDuplicateInspectGroup(null)}
                  style={{
                    padding: '8px 18px',
                    borderRadius: 10,
                    border: 'none',
                    background: '#0F172A',
                    color: '#FFFFFF',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Close Inspector
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: VIEW VERIFIED INVOICE */}
      {viewInvoice && (
        <div
          className="modal-backdrop-safe"
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(15, 23, 42, 0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 99999,
            padding: 20,
          }}
        >
          <div
            className="modal-scroll-card"
            style={{
              background: '#FFFFFF',
              borderRadius: 20,
              width: '100%',
              maxWidth: 500,
              boxShadow: '0 20px 40px rgba(0,0,0,0.25)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                padding: '16px 20px',
                borderBottom: '1px solid #E2E8F0',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                background: '#F8FAFC',
              }}
            >
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: '#0F172A' }}>
                Cleared Invoice Record: {viewInvoice.invoiceNo}
              </h3>
              <button
                onClick={() => setViewInvoice(null)}
                style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#64748B' }}
              >
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: 20, display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, borderBottom: '1px solid #F1F5F9', paddingBottom: 8 }}>
                <span style={{ color: '#64748B', fontSize: 12 }}>Client:</span>
                <span style={{ fontWeight: 800, color: '#0F172A', fontSize: 13 }}>{viewInvoice.client}</span>
              </div>
              {viewInvoice.projectMilestone && (
                <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, borderBottom: '1px solid #F1F5F9', paddingBottom: 8 }}>
                  <span style={{ color: '#64748B', fontSize: 12 }}>Project / Milestone:</span>
                  <span style={{ fontWeight: 600, color: '#334155', fontSize: 12.5 }}>{viewInvoice.projectMilestone}</span>
                </div>
              )}
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, borderBottom: '1px solid #F1F5F9', paddingBottom: 8 }}>
                <span style={{ color: '#64748B', fontSize: 12 }}>Invoice Date / Cleared Date:</span>
                <span style={{ color: '#0F172A', fontSize: 13 }}>
                  {viewInvoice.invoiceDate} / {viewInvoice.clearedDate || viewInvoice.invoiceDate}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, borderBottom: '1px solid #F1F5F9', paddingBottom: 8 }}>
                <span style={{ color: '#64748B', fontSize: 12 }}>Basic Amount + GST (18%):</span>
                <span style={{ fontWeight: 700, color: '#2563EB', fontSize: 13 }}>
                  {inr(viewInvoice.basicAmount)} + {inr(viewInvoice.gstAmount)}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, borderBottom: '1px solid #F1F5F9', paddingBottom: 8 }}>
                <span style={{ color: '#64748B', fontSize: 12 }}>Total Invoice Value &amp; Paid:</span>
                <span style={{ fontWeight: 800, color: '#059669', fontSize: 15 }}>
                  {inr(viewInvoice.totalInvoiceValue)} ({inr(viewInvoice.amountReceived)} Paid)
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, borderBottom: '1px solid #F1F5F9', paddingBottom: 8 }}>
                <span style={{ color: '#64748B', fontSize: 12 }}>Payment Reference:</span>
                <span style={{ fontFamily: 'monospace', color: '#334155', fontSize: 12 }}>
                  {viewInvoice.paymentReference || 'BANK-SETTLED'}
                </span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, borderBottom: '1px solid #F1F5F9', paddingBottom: 8 }}>
                <span style={{ color: '#64748B', fontSize: 12 }}>GST Status:</span>
                <span style={{ color: '#0F766E', fontWeight: 700, fontSize: 12 }}>{viewInvoice.gstStatus || 'Reconciled'}</span>
              </div>
              {Array.isArray(viewInvoice.items) && viewInvoice.items.length > 0 && (
                <div style={{ maxHeight: 160, overflowY: 'auto', border: '1px solid #E2E8F0', borderRadius: 10 }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5, textAlign: 'left' }}>
                    <thead>
                      <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', color: '#475569' }}>
                        <th style={{ padding: '6px 8px' }}>EMP ID</th>
                        <th style={{ padding: '6px 8px' }}>CANDIDATE</th>
                        <th style={{ padding: '6px 8px' }}>PROCESS</th>
                        <th style={{ padding: '6px 8px', textAlign: 'right' }}>AMOUNT</th>
                      </tr>
                    </thead>
                    <tbody>
                      {viewInvoice.items.map((it, idx) => (
                        <tr key={idx} style={{ borderBottom: '1px solid #F1F5F9' }}>
                          <td style={{ padding: '5px 8px', fontFamily: 'monospace', color: '#475569' }}>{it.empId || '—'}</td>
                          <td style={{ padding: '5px 8px', fontWeight: 700, color: '#0F172A' }}>{it.employeeName || '—'}</td>
                          <td style={{ padding: '5px 8px', color: '#475569' }}>{it.processLob || '—'}</td>
                          <td style={{ padding: '5px 8px', textAlign: 'right', fontWeight: 700 }}>{inr(it.amount || it.ratePerSeat || 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {viewInvoice.remarks && (
                <div style={{ background: '#F8FAFC', padding: 10, borderRadius: 8, fontSize: 12, color: '#475569' }}>
                  <strong>Remarks:</strong> {viewInvoice.remarks}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 10 }}>
                <button
                  onClick={() => setViewInvoice(null)}
                  style={{
                    padding: '8px 18px',
                    borderRadius: 10,
                    border: 'none',
                    background: '#0F172A',
                    color: '#FFFFFF',
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
