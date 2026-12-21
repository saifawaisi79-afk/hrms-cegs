'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, m } from 'framer-motion';
import { backdropVariants, dialogVariants } from '@/lib/motion';
import {
  CALL_STATUS_BUCKETS,
  CANDIDATE_LANGUAGE_CATALOG,
  QUALIFICATION_BUCKETS,
  formatCandidateExportFilename,
} from '@/lib/candidate-export';

const STAGE_OPTIONS = [
  { key: 'all', label: 'All Stages' },
  { key: 'calls', label: 'Connected Calls' },
  { key: 'interviews', label: 'Interviews Scheduled' },
  { key: 'walkins', label: 'Walk-ins' },
  { key: 'selected', label: 'Selected' },
  { key: 'joined', label: 'Joined' },
];

const DEFAULT_FILTERS = () => {
  const now = new Date();
  const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return {
    months: [currentYm],
    fromDate: '',
    toDate: '',
    languages: [],
    languageMode: 'any',
    languageSearch: '',
    stage: 'all',
    employees: [],
    companies: [],
    companySearch: '',
    callStatuses: [],
    qualifications: [],
    qualificationSearch: '',
    location: '',
    response: '',
    experienceMode: 'all',
    minExperience: '',
    maxExperience: '',
    search: '',
    dedupeByPhone: false,
  };
};

export function CandidateExportModal({ isOpen, onClose, employeeList = [] }) {
  const [filters, setFilters] = useState(() => DEFAULT_FILTERS());
  const [meta, setMeta] = useState(null);
  const [metaLoading, setMetaLoading] = useState(false);
  const [previewState, setPreviewState] = useState({
    loading: false,
    error: null,
    totalMatched: 0,
    pdfMaxRows: 1500,
    canExportPdf: true,
    summaryByStage: {},
    preview: [],
  });
  const [downloadingFormat, setDownloadingFormat] = useState(null);
  const [downloadError, setDownloadError] = useState(null);

  // Body scroll-lock + Escape key close while modal is open
  useEffect(() => {
    if (!isOpen || typeof document === 'undefined') return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  // Load distinct months, languages, companies, recruiters metadata when opened
  useEffect(() => {
    if (!isOpen) return undefined;
    let cancelled = false;
    const loadMeta = async () => {
      setMetaLoading(true);
      try {
        const token = typeof window !== 'undefined' ? localStorage.getItem('cegs_token') : '';
        const res = await fetch('/api/candidates/export?mode=meta', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const data = await res.json().catch(() => ({}));
        if (!cancelled && res.ok) {
          setMeta(data);
          // Ensure initial month exists in DB; if not, switch to most recent month available
          if (Array.isArray(data.months) && data.months.length > 0) {
            setFilters((prev) => {
              if (
                prev.months.length === 1 &&
                !data.months.some((m) => m.ym === prev.months[0])
              ) {
                return { ...prev, months: [data.months[0].ym] };
              }
              return prev;
            });
          }
        }
      } catch (err) {
        console.warn('Failed to fetch candidate export metadata:', err);
      } finally {
        if (!cancelled) setMetaLoading(false);
      }
    };
    loadMeta();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const fetchPreview = useCallback(async (activeFilters, signal) => {
    setPreviewState((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('cegs_token') : '';
      const res = await fetch('/api/candidates/export', {
        method: 'POST',
        signal,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ mode: 'preview', filters: activeFilters }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || `Server responded (${res.status})`);
      }
      setPreviewState({
        loading: false,
        error: null,
        totalMatched: data.totalMatched || 0,
        pdfMaxRows: data.pdfMaxRows || 1500,
        canExportPdf: data.canExportPdf !== false,
        summaryByStage: data.summaryByStage || {},
        preview: Array.isArray(data.preview) ? data.preview : [],
      });
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setPreviewState((prev) => ({
        ...prev,
        loading: false,
        error: err?.message || 'Unable to load candidate preview',
      }));
    }
  }, []);

  // Debounced live preview on filter changes
  useEffect(() => {
    if (!isOpen) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetchPreview(filters, controller.signal);
    }, 240);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [isOpen, filters, fetchPreview]);

  const recruiterOptions = useMemo(() => {
    const merged = new Set([...(employeeList || []), ...(meta?.recruiters || [])].filter(Boolean));
    return [...merged].sort((a, b) => a.localeCompare(b));
  }, [employeeList, meta]);

  const languageOptions = useMemo(() => {
    if (Array.isArray(meta?.languages) && meta.languages.length > 0) return meta.languages;
    return CANDIDATE_LANGUAGE_CATALOG.map((item) => ({ ...item, count: null }));
  }, [meta]);

  const toggleArrayItem = (field, value) => {
    setDownloadError(null);
    setFilters((prev) => {
      const arr = Array.isArray(prev[field]) ? prev[field] : [];
      const exists = arr.includes(value);
      return {
        ...prev,
        [field]: exists ? arr.filter((x) => x !== value) : [...arr, value],
      };
    });
  };

  const resetAllFilters = () => {
    setDownloadError(null);
    setFilters({
      ...DEFAULT_FILTERS(),
      months: meta?.months?.[0]?.ym ? [meta.months[0].ym] : [],
    });
  };

  const handleDownload = async (format) => {
    if (downloadingFormat || previewState.loading) return;
    setDownloadError(null);
    setDownloadingFormat(format);
    try {
      const token = typeof window !== 'undefined' ? localStorage.getItem('cegs_token') : '';
      const res = await fetch('/api/candidates/export', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          mode: 'download',
          format,
          filters,
        }),
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = formatCandidateExportFilename(filters, format);
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setDownloadError(err?.message || 'Failed to export candidates');
    } finally {
      setDownloadingFormat(null);
    }
  };

  const chipStyle = (active, activeColor = '#1E3A8A', activeBg = '#DBEAFE') => ({
    padding: '5px 11px',
    borderRadius: 99,
    fontSize: 11.5,
    fontWeight: 700,
    border: active ? `1.5px solid ${activeColor}` : '1px solid #CBD5E1',
    background: active ? activeBg : '#FFFFFF',
    color: active ? activeColor : '#334155',
    cursor: 'pointer',
    transition: 'all 0.15s ease',
    whiteSpace: 'nowrap',
  });

  const labelStyle = {
    display: 'block',
    fontSize: 11,
    fontWeight: 800,
    color: '#475569',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
    marginBottom: 6,
  };

  const inputStyle = {
    width: '100%',
    padding: '8px 11px',
    borderRadius: 10,
    border: '1px solid #CBD5E1',
    fontSize: 12.5,
    color: '#0F172A',
    background: '#FFFFFF',
    outline: 'none',
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <m.div
          key="candidate-export-backdrop"
          variants={backdropVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          role="dialog"
          aria-modal="true"
          aria-label="Export Candidate Data"
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose?.();
          }}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 9999,
            background: 'rgba(15, 23, 42, 0.6)',
            backdropFilter: 'blur(6px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <m.div
            key="candidate-export-panel"
            variants={dialogVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            style={{
              width: 'min(1080px, 100%)',
              height: 'min(90dvh, 860px)',
              maxHeight: 'calc(100dvh - 32px)',
              background: '#FFFFFF',
              borderRadius: 22,
              boxShadow: '0 24px 60px rgba(15, 23, 42, 0.28)',
              border: '1px solid #E2E8F0',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
        {/* Fixed Header */}
        <div
          style={{
            flexShrink: 0,
            background: 'linear-gradient(135deg, #0F172A 0%, #1E3A8A 100%)',
            color: '#FFFFFF',
            padding: '16px 24px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: 18, fontWeight: 800, letterSpacing: '-0.02em' }}>
                Export Candidate Data
              </h3>
              <span
                style={{
                  background: 'rgba(52, 211, 153, 0.2)',
                  color: '#6EE7B7',
                  border: '1px solid rgba(52, 211, 153, 0.35)',
                  borderRadius: 99,
                  padding: '3px 10px',
                  fontSize: 11,
                  fontWeight: 800,
                }}
              >
                HR &amp; Super Admin Only
              </span>
              <span
                style={{
                  background: '#F59E0B',
                  color: '#0F172A',
                  borderRadius: 99,
                  padding: '3px 11px',
                  fontSize: 11.5,
                  fontWeight: 900,
                }}
              >
                {previewState.loading
                  ? 'Filtering...'
                  : `${previewState.totalMatched.toLocaleString('en-IN')} Candidates Matched`}
              </span>
            </div>
            <p style={{ margin: '4px 0 0 0', fontSize: 12, color: '#CBD5E1' }}>
              Filter candidate sheets across months, languages, company, stage, recruiter, qualification &amp; experience ({meta?.totalCandidates ? `${meta.totalCandidates.toLocaleString('en-IN')} total rows in database` : 'live MongoDB query'}).
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={resetAllFilters}
              style={{
                background: 'rgba(255,255,255,0.14)',
                color: '#FFFFFF',
                border: '1px solid rgba(255,255,255,0.22)',
                borderRadius: 10,
                padding: '7px 12px',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Reset Filters
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              style={{
                width: 34,
                height: 34,
                borderRadius: 10,
                background: 'rgba(255,255,255,0.14)',
                color: '#FFFFFF',
                border: '1px solid rgba(255,255,255,0.2)',
                fontSize: 18,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              ×
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <div
          style={{
            flex: '1 1 auto',
            minHeight: 0,
            overflowY: 'auto',
            overscrollBehavior: 'contain',
            WebkitOverflowScrolling: 'touch',
            padding: '18px 24px',
            background: '#F8FAFC',
          }}
        >
          {/* 1. MONTHS & CUSTOM DATE RANGE */}
          <div
            style={{
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 16,
              padding: 16,
              marginBottom: 14,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <span style={{ ...labelStyle, marginBottom: 0 }}>1. Filter by Month(s) or Date Range</span>
              <span style={{ fontSize: 11, color: '#64748B', fontWeight: 600 }}>
                {metaLoading ? 'Loading months...' : 'Select one or multiple months (or All Months)'}
              </span>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 7, marginBottom: 12 }}>
              <button
                type="button"
                onClick={() => setFilters((prev) => ({ ...prev, months: [] }))}
                style={chipStyle(filters.months.length === 0, '#065F46', '#D1FAE5')}
              >
                All Months {meta?.totalCandidates ? `(${meta.totalCandidates.toLocaleString('en-IN')})` : ''}
              </button>
              {(meta?.months || []).map((m) => (
                <button
                  key={m.ym}
                  type="button"
                  onClick={() => toggleArrayItem('months', m.ym)}
                  style={chipStyle(filters.months.includes(m.ym), '#1E3A8A', '#DBEAFE')}
                >
                  {m.label} ({m.count.toLocaleString('en-IN')})
                </button>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
              <div>
                <label style={{ ...labelStyle, fontSize: 10 }}>From Date (Optional)</label>
                <input
                  type="date"
                  style={inputStyle}
                  value={filters.fromDate}
                  onChange={(e) => setFilters((prev) => ({ ...prev, fromDate: e.target.value }))}
                />
              </div>
              <div>
                <label style={{ ...labelStyle, fontSize: 10 }}>To Date (Optional)</label>
                <input
                  type="date"
                  style={inputStyle}
                  value={filters.toDate}
                  onChange={(e) => setFilters((prev) => ({ ...prev, toDate: e.target.value }))}
                />
              </div>
              <div>
                <label style={{ ...labelStyle, fontSize: 10 }}>Keyword Search (Name / Phone / Notes)</label>
                <input
                  type="text"
                  style={inputStyle}
                  placeholder="Search name, phone, follow-up..."
                  value={filters.search}
                  onChange={(e) => setFilters((prev) => ({ ...prev, search: e.target.value }))}
                />
              </div>
            </div>
          </div>

          {/* 2. LANGUAGES FILTER */}
          <div
            style={{
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 16,
              padding: 16,
              marginBottom: 14,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 10 }}>
              <span style={{ ...labelStyle, marginBottom: 0 }}>
                2. Filter by Languages {filters.languages.length > 0 ? `(${filters.languages.length} selected)` : '(All Languages)'}
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ display: 'inline-flex', borderRadius: 99, border: '1px solid #CBD5E1', overflow: 'hidden' }}>
                  <button
                    type="button"
                    onClick={() => setFilters((p) => ({ ...p, languageMode: 'any' }))}
                    style={{
                      border: 'none',
                      padding: '4px 10px',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: filters.languageMode === 'any' ? '#7C3AED' : '#FFFFFF',
                      color: filters.languageMode === 'any' ? '#FFFFFF' : '#475569',
                    }}
                  >
                    Match ANY
                  </button>
                  <button
                    type="button"
                    onClick={() => setFilters((p) => ({ ...p, languageMode: 'all' }))}
                    style={{
                      border: 'none',
                      padding: '4px 10px',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                      background: filters.languageMode === 'all' ? '#7C3AED' : '#FFFFFF',
                      color: filters.languageMode === 'all' ? '#FFFFFF' : '#475569',
                    }}
                  >
                    Must Know ALL
                  </button>
                </div>
                {filters.languages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setFilters((p) => ({ ...p, languages: [] }))}
                    style={{ border: 'none', background: 'transparent', color: '#DC2626', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                  >
                    Clear Languages
                  </button>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
              {languageOptions.map((lang) => (
                <button
                  key={lang.key}
                  type="button"
                  onClick={() => toggleArrayItem('languages', lang.key)}
                  style={chipStyle(filters.languages.includes(lang.key), '#6D28D9', '#F3E8FF')}
                >
                  {lang.label}
                  {typeof lang.count === 'number' && lang.count > 0 ? ` (${lang.count.toLocaleString('en-IN')})` : ''}
                </button>
              ))}
            </div>
            <input
              type="text"
              style={{ ...inputStyle, maxWidth: 340 }}
              placeholder="Or type custom language keyword (e.g. Tulu, Kashmiri, Nepali)..."
              value={filters.languageSearch}
              onChange={(e) => setFilters((p) => ({ ...p, languageSearch: e.target.value }))}
            />
          </div>

          {/* 3. REMAINING FILTERS ("STAGE, RECRUITER, COMPANY, CALL STATUS, QUALIFICATION, EXPERIENCE, LOCATION") */}
          <div
            style={{
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 16,
              padding: 16,
              marginBottom: 14,
            }}
          >
            <span style={labelStyle}>3. Additional Candidate Filters (Stage, Company, Call Status, Qualification &amp; More)</span>

            {/* Stage pills */}
            <div style={{ marginBottom: 12 }}>
              <label style={{ ...labelStyle, fontSize: 10 }}>Pipeline Stage / Category</label>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {STAGE_OPTIONS.map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => setFilters((p) => ({ ...p, stage: st.key }))}
                    style={chipStyle(filters.stage === st.key, '#0F766E', '#CCFBF1')}
                  >
                    {st.label}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 10, marginBottom: 12 }}>
              <div>
                <label style={{ ...labelStyle, fontSize: 10 }}>Recruiter / Employee</label>
                <select
                  style={inputStyle}
                  value={filters.employees[0] || 'ALL'}
                  onChange={(e) =>
                    setFilters((p) => ({
                      ...p,
                      employees: e.target.value === 'ALL' ? [] : [e.target.value],
                    }))
                  }
                >
                  <option value="ALL">All Recruiters</option>
                  {recruiterOptions.map((emp) => (
                    <option key={emp} value={emp}>{emp}</option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ ...labelStyle, fontSize: 10 }}>Company / Client</label>
                <select
                  style={inputStyle}
                  value={filters.companies[0] || 'ALL'}
                  onChange={(e) =>
                    setFilters((p) => ({
                      ...p,
                      companies: e.target.value === 'ALL' ? [] : [e.target.value],
                    }))
                  }
                >
                  <option value="ALL">All Companies</option>
                  {(meta?.companies || []).map((co) => (
                    <option key={co.name} value={co.name}>
                      {co.name} ({co.count.toLocaleString('en-IN')})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ ...labelStyle, fontSize: 10 }}>Location / City</label>
                <input
                  type="text"
                  style={inputStyle}
                  placeholder="e.g. Bengaluru, Chennai, Andhra"
                  value={filters.location}
                  onChange={(e) => setFilters((p) => ({ ...p, location: e.target.value }))}
                />
              </div>

              <div>
                <label style={{ ...labelStyle, fontSize: 10 }}>Response / Follow-up Text</label>
                <input
                  type="text"
                  style={inputStyle}
                  placeholder="e.g. Interested, Interview, Not looking"
                  value={filters.response}
                  onChange={(e) => setFilters((p) => ({ ...p, response: e.target.value }))}
                />
              </div>
            </div>

            {/* Call Status & Qualification chips */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 12, marginBottom: 12 }}>
              <div>
                <label style={{ ...labelStyle, fontSize: 10 }}>Call Status</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                  {(meta?.callStatusBuckets || CALL_STATUS_BUCKETS).map((st) => (
                    <button
                      key={st.key}
                      type="button"
                      onClick={() => toggleArrayItem('callStatuses', st.key)}
                      style={chipStyle(filters.callStatuses.includes(st.key), '#B45309', '#FEF3C7')}
                    >
                      {st.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label style={{ ...labelStyle, fontSize: 10 }}>Qualification</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 6 }}>
                  {(meta?.qualificationBuckets || QUALIFICATION_BUCKETS).map((q) => (
                    <button
                      key={q.key}
                      type="button"
                      onClick={() => toggleArrayItem('qualifications', q.key)}
                      style={chipStyle(filters.qualifications.includes(q.key), '#1D4ED8', '#EFF6FF')}
                    >
                      {q.label}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  style={inputStyle}
                  placeholder="Or type qualification (e.g. BCom, BCA, 12th)..."
                  value={filters.qualificationSearch}
                  onChange={(e) => setFilters((p) => ({ ...p, qualificationSearch: e.target.value }))}
                />
              </div>
            </div>

            {/* Experience + Deduplication row */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12, paddingTop: 6, borderTop: '1px dashed #E2E8F0' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                <span style={{ fontSize: 11, fontWeight: 800, color: '#475569' }}>EXPERIENCE:</span>
                {[
                  { key: 'all', label: 'All' },
                  { key: 'fresher', label: 'Fresher (0 yrs)' },
                  { key: 'experienced', label: 'Experienced (>0 yrs)' },
                ].map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setFilters((p) => ({ ...p, experienceMode: opt.key }))}
                    style={chipStyle(filters.experienceMode === opt.key, '#0F172A', '#E2E8F0')}
                  >
                    {opt.label}
                  </button>
                ))}
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  placeholder="Min yrs"
                  value={filters.minExperience}
                  onChange={(e) => setFilters((p) => ({ ...p, minExperience: e.target.value }))}
                  style={{ ...inputStyle, width: 88 }}
                />
                <input
                  type="number"
                  min={0}
                  step="0.5"
                  placeholder="Max yrs"
                  value={filters.maxExperience}
                  onChange={(e) => setFilters((p) => ({ ...p, maxExperience: e.target.value }))}
                  style={{ ...inputStyle, width: 88 }}
                />
              </div>

              <label
                style={{
                  marginLeft: 'auto',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 8,
                  fontSize: 12,
                  fontWeight: 700,
                  color: '#0F172A',
                  cursor: 'pointer',
                  background: filters.dedupeByPhone ? '#ECFDF5' : '#F8FAFC',
                  border: `1px solid ${filters.dedupeByPhone ? '#10B981' : '#CBD5E1'}`,
                  padding: '6px 12px',
                  borderRadius: 10,
                }}
              >
                <input
                  type="checkbox"
                  checked={filters.dedupeByPhone}
                  onChange={(e) => setFilters((p) => ({ ...p, dedupeByPhone: e.target.checked }))}
                />
                <span>Unique Candidates Only (deduplicate by phone)</span>
              </label>
            </div>
          </div>

          {/* 4. LIVE MATCH PREVIEW */}
          <div
            style={{
              background: '#FFFFFF',
              border: '1px solid #E2E8F0',
              borderRadius: 16,
              padding: 16,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: '#0F172A' }}>
                Live Preview {previewState.totalMatched > 0 ? `(showing first ${previewState.preview.length} of ${previewState.totalMatched.toLocaleString('en-IN')})` : ''}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {Object.entries(previewState.summaryByStage || {}).map(([st, cnt]) => (
                  <span
                    key={st}
                    style={{
                      background: '#F1F5F9',
                      color: '#334155',
                      borderRadius: 99,
                      padding: '3px 9px',
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  >
                    {st}: {Number(cnt).toLocaleString('en-IN')}
                  </span>
                ))}
              </div>
            </div>

            {previewState.error && (
              <div style={{ background: '#FEF2F2', border: '1px solid #FECACA', color: '#991B1B', padding: '10px 12px', borderRadius: 10, fontSize: 12.5, fontWeight: 600, marginBottom: 10 }}>
                {previewState.error}
              </div>
            )}

            <div style={{ overflowX: 'auto', border: '1px solid #E2E8F0', borderRadius: 12 }}>
              <table style={{ width: '100%', minWidth: 860, borderCollapse: 'collapse', fontSize: 11.5 }}>
                <thead>
                  <tr style={{ background: '#F8FAFC', borderBottom: '1px solid #E2E8F0', textAlign: 'left', color: '#475569' }}>
                    <th style={{ padding: '8px 10px' }}>#</th>
                    <th style={{ padding: '8px 10px' }}>Date</th>
                    <th style={{ padding: '8px 10px' }}>Candidate</th>
                    <th style={{ padding: '8px 10px' }}>Phone</th>
                    <th style={{ padding: '8px 10px' }}>Languages</th>
                    <th style={{ padding: '8px 10px' }}>Qual / Exp</th>
                    <th style={{ padding: '8px 10px' }}>Location</th>
                    <th style={{ padding: '8px 10px' }}>Company</th>
                    <th style={{ padding: '8px 10px' }}>Status</th>
                    <th style={{ padding: '8px 10px' }}>Stage</th>
                    <th style={{ padding: '8px 10px' }}>Recruiter</th>
                  </tr>
                </thead>
                <tbody>
                  {previewState.preview.length === 0 ? (
                    <tr>
                      <td colSpan={11} style={{ padding: 24, textAlign: 'center', color: '#64748B', fontWeight: 600 }}>
                        {previewState.loading ? 'Searching candidate records...' : 'No candidates matched these filters.'}
                      </td>
                    </tr>
                  ) : (
                    previewState.preview.map((r) => (
                      <tr key={`${r.slNo}-${r.date}-${r.number}`} style={{ borderBottom: '1px solid #F1F5F9' }}>
                        <td style={{ padding: '7px 10px', color: '#64748B', fontWeight: 700 }}>{r.slNo}</td>
                        <td style={{ padding: '7px 10px', whiteSpace: 'nowrap', fontWeight: 600 }}>{r.date}</td>
                        <td style={{ padding: '7px 10px', fontWeight: 700, color: '#0F172A' }}>{r.name}</td>
                        <td style={{ padding: '7px 10px', fontFamily: 'JetBrains Mono, monospace', whiteSpace: 'nowrap' }}>{r.number}</td>
                        <td style={{ padding: '7px 10px', color: '#6D28D9', fontWeight: 600 }}>{r.languages}</td>
                        <td style={{ padding: '7px 10px' }}>{r.experience > 0 ? `${r.qualification} (${r.experience}y)` : r.qualification}</td>
                        <td style={{ padding: '7px 10px' }}>{r.location}</td>
                        <td style={{ padding: '7px 10px', fontWeight: 600 }}>{r.company}</td>
                        <td style={{ padding: '7px 10px' }}>{r.callStatus}</td>
                        <td style={{ padding: '7px 10px' }}>
                          <span style={{ background: '#EFF6FF', color: '#1D4ED8', padding: '2px 7px', borderRadius: 6, fontWeight: 700, fontSize: 10.5 }}>
                            {r.stage}
                          </span>
                        </td>
                        <td style={{ padding: '7px 10px' }}>{r.employee}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Fixed Footer */}
        <div
          style={{
            flexShrink: 0,
            padding: '14px 24px',
            borderTop: '1px solid #E2E8F0',
            background: '#FFFFFF',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ fontSize: 12, color: downloadError ? '#DC2626' : '#64748B', fontWeight: 600 }}>
            {downloadError
              ? downloadError
              : !previewState.canExportPdf
                ? `PDF limit is ${previewState.pdfMaxRows.toLocaleString('en-IN')} rows (${previewState.totalMatched.toLocaleString('en-IN')} matched). Use Excel (.xlsx) or CSV for full export, or narrow filters for PDF.`
                : 'Ready to export matched candidate records in Excel, CSV, or PDF.'}
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                background: '#FFFFFF',
                border: '1px solid #CBD5E1',
                borderRadius: 10,
                padding: '9px 16px',
                fontSize: 12.5,
                fontWeight: 700,
                color: '#475569',
                cursor: 'pointer',
              }}
            >
              Close
            </button>
            <button
              type="button"
              disabled={downloadingFormat !== null || previewState.loading || previewState.totalMatched === 0}
              onClick={() => handleDownload('csv')}
              style={{
                background: '#F1F5F9',
                border: '1px solid #CBD5E1',
                borderRadius: 10,
                padding: '9px 16px',
                fontSize: 12.5,
                fontWeight: 800,
                color: '#0F172A',
                cursor: downloadingFormat !== null || previewState.totalMatched === 0 ? 'not-allowed' : 'pointer',
                opacity: downloadingFormat !== null || previewState.totalMatched === 0 ? 0.6 : 1,
              }}
            >
              {downloadingFormat === 'csv' ? 'Exporting CSV...' : 'Download CSV (.csv)'}
            </button>
            <button
              type="button"
              disabled={downloadingFormat !== null || previewState.loading || previewState.totalMatched === 0}
              onClick={() => handleDownload('xlsx')}
              style={{
                background: 'linear-gradient(135deg, #059669 0%, #10B981 100%)',
                border: 'none',
                borderRadius: 10,
                padding: '9px 18px',
                fontSize: 12.5,
                fontWeight: 800,
                color: '#FFFFFF',
                cursor: downloadingFormat !== null || previewState.totalMatched === 0 ? 'not-allowed' : 'pointer',
                boxShadow: '0 2px 8px rgba(16, 185, 129, 0.28)',
                opacity: downloadingFormat !== null || previewState.totalMatched === 0 ? 0.6 : 1,
              }}
            >
              {downloadingFormat === 'xlsx' ? 'Exporting Excel...' : 'Download Excel (.xlsx)'}
            </button>
            <button
              type="button"
              disabled={
                downloadingFormat !== null ||
                previewState.loading ||
                previewState.totalMatched === 0 ||
                !previewState.canExportPdf
              }
              onClick={() => handleDownload('pdf')}
              title={
                previewState.canExportPdf
                  ? 'Download formatted PDF register'
                  : `Narrow filters under ${previewState.pdfMaxRows} rows for PDF`
              }
              style={{
                background: 'linear-gradient(135deg, #1E3A8A 0%, #2563EB 100%)',
                border: 'none',
                borderRadius: 10,
                padding: '9px 18px',
                fontSize: 12.5,
                fontWeight: 800,
                color: '#FFFFFF',
                cursor:
                  downloadingFormat !== null || previewState.totalMatched === 0 || !previewState.canExportPdf
                    ? 'not-allowed'
                    : 'pointer',
                boxShadow: '0 2px 8px rgba(37, 99, 235, 0.28)',
                opacity:
                  downloadingFormat !== null || previewState.totalMatched === 0 || !previewState.canExportPdf
                    ? 0.5
                    : 1,
              }}
            >
              {downloadingFormat === 'pdf' ? 'Exporting PDF...' : 'Download PDF (.pdf)'}
            </button>
          </div>
        </div>
      </m.div>
    </m.div>
      )}
    </AnimatePresence>
  );
}
