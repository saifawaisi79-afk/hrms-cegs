import * as XLSX from 'xlsx';
import { normalizeCandidateDate, formatSheetDateDisplay } from '@/lib/candidate-dates';
import { employeeNamesMatch, normalizePersonName } from '@/lib/recruiter-names';
import { candidateMatchesTask, isConnectedCall } from '@/lib/recruiter-targets';

/**
 * Strict role gate for bulk Candidate Data Export:
 * ONLY HR (admin role) and Super Admin (super_admin role) portals are permitted.
 * Finance, regular employees, and IT Team are explicitly excluded.
 */
export function canExportCandidateData(user) {
  if (!user) return false;
  const role = String(user.role || '').trim().toLowerCase();
  if (role === 'super_admin' || role === 'admin' || role === 'hr' || role === 'hr_manager') {
    return true;
  }
  return false;
}

export const CANDIDATE_LANGUAGE_CATALOG = [
  { key: 'ENGLISH', label: 'English', aliases: ['ENGLISH', 'ENG', 'ENH', 'ENGLSIH', 'E'] },
  { key: 'HINDI', label: 'Hindi', aliases: ['HINDI', 'HIN', 'HUN', 'HND', 'H'] },
  { key: 'KANNADA', label: 'Kannada', aliases: ['KANNADA', 'KAN', 'KANN', 'KSN', 'KN', 'KANADA', 'K'] },
  { key: 'TAMIL', label: 'Tamil', aliases: ['TAMIL', 'TAM', 'TANIL', 'TML'] },
  { key: 'TELUGU', label: 'Telugu', aliases: ['TELUGU', 'TELGU', 'TEKGU', 'TELGUM', 'TEL'] },
  { key: 'MALAYALAM', label: 'Malayalam', aliases: ['MALAYALAM', 'MALYALAM', 'MALAYLAM', 'MAL', 'MLY'] },
  { key: 'MARATHI', label: 'Marathi', aliases: ['MARATHI', 'MARTHI', 'MAR'] },
  { key: 'BENGALI', label: 'Bengali', aliases: ['BENGALI', 'BEN', 'BANGLA'] },
  { key: 'ODIA', label: 'Odia / Oriya', aliases: ['ODIA', 'ORIYA', 'ODIYA', 'OD', 'O'] },
  { key: 'URDU', label: 'Urdu', aliases: ['URDU', 'URD'] },
  { key: 'ASSAMESE', label: 'Assamese', aliases: ['ASSAMESE', 'ASSAMI', 'ASSAMIES', 'ASM'] },
  { key: 'PUNJABI', label: 'Punjabi', aliases: ['PUNJABI', 'PUN'] },
  { key: 'GUJARATI', label: 'Gujarati', aliases: ['GUJARATI', 'GUJ'] },
  { key: 'MANIPURI', label: 'Manipuri', aliases: ['MANIPURI'] },
  { key: 'NEPALI', label: 'Nepali', aliases: ['NEPALI', 'NEP'] },
];

const LANGUAGE_ALIAS_TO_KEY = new Map();
for (const entry of CANDIDATE_LANGUAGE_CATALOG) {
  for (const alias of entry.aliases) {
    LANGUAGE_ALIAS_TO_KEY.set(alias, entry.key);
  }
}

export const CALL_STATUS_BUCKETS = [
  { key: 'CONNECTED', label: 'Connected' },
  { key: 'RNR', label: 'RNR / No Answer' },
  { key: 'BUSY', label: 'Busy' },
  { key: 'SWITCHED_OFF', label: 'Switched Off' },
  { key: 'CALL_BACK', label: 'Call Back Later' },
  { key: 'NOT_REACHABLE', label: 'Not Reachable / Invalid / Out of Service' },
  { key: 'REJECTED_NOT_INTERESTED', label: 'Rejected / Not Interested' },
];

export const QUALIFICATION_BUCKETS = [
  { key: '10TH', label: '10th / SSLC' },
  { key: '12TH_PUC', label: '12th / PUC / Inter' },
  { key: 'DIPLOMA', label: 'Diploma / ITI' },
  { key: 'GRADUATE', label: 'Graduate (BA / BCom / BSc / BBA)' },
  { key: 'BTECH_BE', label: 'Engineering (BE / B.Tech / BCA)' },
  { key: 'POST_GRADUATE', label: 'Post Graduate (MBA / MCA / MA / MSc)' },
];

const EXPORT_MONTH_NAMES = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

export function formatYmLabel(ym) {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return String(ym || '');
  const idx = parseInt(m[2], 10) - 1;
  return `${EXPORT_MONTH_NAMES[idx] || m[2]} ${m[1]}`;
}

export function resolveCandidateIsoDate(cand) {
  const normalized = normalizeCandidateDate(cand?.date);
  if (normalized) return normalized;
  if (cand?.createdAt) {
    const dt = new Date(cand.createdAt);
    if (!Number.isNaN(dt.getTime())) {
      try {
        return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(dt);
      } catch {
        return dt.toISOString().slice(0, 10);
      }
    }
  }
  return '';
}

export function tokenizeLanguageString(raw) {
  return String(raw || '')
    .toUpperCase()
    .split(/[^A-Z]+/)
    .filter(Boolean);
}

/**
 * Extracts canonical language keys (e.g. ENGLISH, HINDI, KANNADA) present in a candidate's
 * languages field, accounting for sheet abbreviations like "E,H,K", "ENG BASIC , HIN", "TELGU".
 */
export function extractCanonicalLanguages(raw) {
  const tokens = tokenizeLanguageString(raw);
  const keys = new Set();
  for (const tok of tokens) {
    const mapped = LANGUAGE_ALIAS_TO_KEY.get(tok);
    if (mapped) keys.add(mapped);
  }
  return [...keys];
}

export function matchesLanguageFilter(cand, selectedLanguages = [], mode = 'any', languageSearch = '') {
  const rawLang = String(cand?.languages || '').toUpperCase().trim();
  const q = String(languageSearch || '').trim().toUpperCase();
  if (q) {
    const tokens = tokenizeLanguageString(rawLang);
    const canonKeys = extractCanonicalLanguages(rawLang);
    const qCanon = LANGUAGE_ALIAS_TO_KEY.get(q) || q;
    const hitRaw = rawLang.includes(q);
    const hitTok = tokens.includes(q) || canonKeys.includes(qCanon);
    if (!hitRaw && !hitTok) return false;
  }

  const list = Array.isArray(selectedLanguages)
    ? selectedLanguages.map((x) => String(x || '').trim().toUpperCase()).filter(Boolean)
    : [];
  if (list.length === 0) return true;

  const candCanon = new Set(extractCanonicalLanguages(rawLang));
  const checkSingle = (langKey) => {
    const canon = LANGUAGE_ALIAS_TO_KEY.get(langKey) || langKey;
    if (candCanon.has(canon)) return true;
    return rawLang.includes(langKey);
  };

  return mode === 'all' ? list.every(checkSingle) : list.some(checkSingle);
}

export function classifyCallStatus(rawStatus) {
  const s = String(rawStatus || '').trim().toUpperCase();
  if (!s || s === 'SELECT STATUS') return 'OTHER';
  if (s.includes('CONNECT') || s === 'CONN' || s === 'CONN*' || s === 'CONNY' || s === 'YES') {
    return 'CONNECTED';
  }
  if (
    s === 'RNR' || s === 'RNR.' || s === 'NR' || s === 'NRR' ||
    s === 'RN' || s === 'RNE' || s === 'RNF' || s === 'RMR' || s === 'RND' ||
    s.includes('NO ANSWER') || s.includes('NO ANSER') || s.includes('NO RESPONSE')
  ) {
    return 'RNR';
  }
  if (s.includes('BUSY') || s === 'BUDY' || s === 'BUYS') {
    return 'BUSY';
  }
  if (s.includes('SWITCH') || s.includes('SWITH') || s === 'SWF') {
    return 'SWITCHED_OFF';
  }
  if (s.includes('CALL BACK') || s.includes('CALLBACK')) {
    return 'CALL_BACK';
  }
  if (
    s.includes('NOT REACH') || s.includes('INVALID') || s.includes('WRONG') ||
    s.includes('OUT OF SERVICE') || s.includes('OUT OF NETWORK') ||
    s.includes('NOT IN SERVICE') || s.includes('NO INCOMING') ||
    s.includes('DISCONNECT') || s.includes('NOT CONNECT')
  ) {
    return 'NOT_REACHABLE';
  }
  if (s.includes('REJECT') || s.includes('NOT LOOKING') || s.includes('NOT INTEREST')) {
    return 'REJECTED_NOT_INTERESTED';
  }
  return 'OTHER';
}

export function classifyQualification(rawQual) {
  const q = String(rawQual || '').trim().toUpperCase().replace(/[^A-Z0-9.+ ]/g, ' ').replace(/\s+/g, ' ');
  if (!q) return 'OTHER';
  if (/\b10(TH)?\b|\bSSLC\b|\bMATRIC\b/.test(q)) return '10TH';
  if (/\b12(TH)?\b|\bPUC\b|\bINTER\b|\bHSC\b|\bPLUS TWO\b/.test(q)) return '12TH_PUC';
  if (/\bDIPLOMA\b|\bITI\b|\bPOLYTECHNIC\b/.test(q)) return 'DIPLOMA';
  if (/\bM\.?\s*B\.?\s*A\b|\bM\.?\s*C\.?\s*A\b|\bM\.?\s*COM\b|\bM\.?\s*SC\b|\bM\.?\s*A\b|\bM\.?\s*TECH\b|\bPG\b|\bPOST GRAD/.test(q)) {
    return 'POST_GRADUATE';
  }
  if (/\bB\.?\s*E\b|\bB\.?\s*TECH\b|\bB\.?\s*C\.?\s*A\b|\bENGINEERING\b/.test(q)) {
    return 'BTECH_BE';
  }
  if (/\bGRADUATE\b|\bGRADUATION\b|\bDEGREE\b|\bB\.?\s*A\b|\bB\.?\s*COM\b|\bB\.?\s*SC\b|\bB\.?\s*B\.?\s*A\b|\bB\.?\s*H\.?\s*M\b/.test(q)) {
    return 'GRADUATE';
  }
  return 'OTHER';
}

export function inferCandidateStageLabel(cand) {
  if (candidateMatchesTask(cand, 'joined')) return 'Joined';
  if (candidateMatchesTask(cand, 'selected')) return 'Selected';
  if (candidateMatchesTask(cand, 'walkins')) return 'Walk-in';
  if (candidateMatchesTask(cand, 'interviews')) return 'Interview Scheduled';
  if (isConnectedCall(cand)) return 'Connected Call';
  return String(cand?.category || 'Call').trim() || 'Call';
}

const STAGE_RANK = {
  Joined: 5,
  Selected: 4,
  'Walk-in': 3,
  'Interview Scheduled': 2,
  'Connected Call': 1,
};

function cleanCompanyToken(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s || s === 'SELECT COMPANY') return '';
  return s.replace(/\s+/g, ' ');
}

function normalizePhoneDigits(num) {
  const digits = String(num || '').replace(/\D/g, '');
  if (digits.length >= 10) return digits.slice(-10);
  return digits;
}

/**
 * Filter raw candidate records by Month(s), Date range, Languages, Stage,
 * Recruiter, Company, Call Status, Qualification, Location, Experience, Search,
 * and optional phone deduplication.
 */
export function filterCandidatesForExport(rawCandidates = [], filters = {}) {
  const monthsSet = new Set(
    (Array.isArray(filters.months) ? filters.months : [])
      .map((m) => String(m || '').trim())
      .filter((m) => /^\d{4}-\d{2}$/.test(m))
  );
  const fromDate = String(filters.fromDate || '').trim();
  const toDate = String(filters.toDate || '').trim();
  const languages = Array.isArray(filters.languages) ? filters.languages : [];
  const languageMode = filters.languageMode === 'all' ? 'all' : 'any';
  const languageSearch = String(filters.languageSearch || '').trim();
  const stage = String(filters.stage || 'all').trim().toLowerCase();
  const employees = (Array.isArray(filters.employees) ? filters.employees : [])
    .map((e) => String(e || '').trim())
    .filter((e) => e && e.toUpperCase() !== 'ALL');
  const companies = (Array.isArray(filters.companies) ? filters.companies : [])
    .map((c) => cleanCompanyToken(c))
    .filter((c) => c && c !== 'ALL');
  const companySearch = String(filters.companySearch || '').trim().toUpperCase();
  const callStatuses = (Array.isArray(filters.callStatuses) ? filters.callStatuses : [])
    .map((s) => String(s || '').trim().toUpperCase())
    .filter((s) => s && s !== 'ALL');
  const qualifications = (Array.isArray(filters.qualifications) ? filters.qualifications : [])
    .map((q) => String(q || '').trim().toUpperCase())
    .filter((q) => q && q !== 'ALL');
  const qualificationSearch = String(filters.qualificationSearch || '').trim().toUpperCase();
  const locationSearch = String(filters.location || '').trim().toUpperCase();
  const responseSearch = String(filters.response || '').trim().toUpperCase();
  const experienceMode = String(filters.experienceMode || 'all').trim().toLowerCase();
  const minExp = filters.minExperience !== '' && filters.minExperience != null ? Number(filters.minExperience) : null;
  const maxExp = filters.maxExperience !== '' && filters.maxExperience != null ? Number(filters.maxExperience) : null;
  const searchQuery = String(filters.search || '').trim().toLowerCase();
  const dedupeByPhone = Boolean(filters.dedupeByPhone);

  const matched = [];

  for (const cand of rawCandidates || []) {
    if (!cand) continue;
    const isoDate = resolveCandidateIsoDate(cand);
    const ym = isoDate ? isoDate.slice(0, 7) : '';

    if (monthsSet.size > 0) {
      if (!ym || !monthsSet.has(ym)) continue;
    }
    if (fromDate && (!isoDate || isoDate < fromDate)) continue;
    if (toDate && (!isoDate || isoDate > toDate)) continue;

    if (!matchesLanguageFilter(cand, languages, languageMode, languageSearch)) continue;

    if (stage && stage !== 'all') {
      if (!candidateMatchesTask(cand, stage)) continue;
    }

    if (employees.length > 0) {
      const empVal = String(cand.employee || '').trim();
      const matchedEmp = employees.some((targetEmp) => {
        if (normalizePersonName(empVal) === normalizePersonName(targetEmp)) return true;
        return employeeNamesMatch(empVal, targetEmp);
      });
      if (!matchedEmp) continue;
    }

    const candCompany = cleanCompanyToken(cand.company);
    if (companies.length > 0) {
      const compCompact = candCompany.replace(/\s+/g, '');
      const hit = companies.some((co) => candCompany === co || compCompact === co.replace(/\s+/g, ''));
      if (!hit) continue;
    }
    if (companySearch && !candCompany.includes(companySearch)) continue;

    if (callStatuses.length > 0) {
      const bucket = classifyCallStatus(cand.callStatus);
      const rawSt = String(cand.callStatus || '').trim().toUpperCase();
      if (!callStatuses.includes(bucket) && !callStatuses.includes(rawSt)) continue;
    }

    if (qualifications.length > 0) {
      const qBucket = classifyQualification(cand.qualification);
      if (!qualifications.includes(qBucket)) continue;
    }
    if (qualificationSearch) {
      const rawQual = String(cand.qualification || '').toUpperCase();
      if (!rawQual.includes(qualificationSearch)) continue;
    }

    if (locationSearch) {
      const loc = String(cand.location || '').toUpperCase();
      if (!loc.includes(locationSearch)) continue;
    }

    if (responseSearch) {
      const respCombined = `${cand.response || ''} ${cand.followUp1 || ''} ${cand.followUp2 || ''} ${cand.followUp3 || ''}`.toUpperCase();
      if (!respCombined.includes(responseSearch)) continue;
    }

    const expNum = Number(cand.experience) || 0;
    if (experienceMode === 'fresher' && expNum > 0) continue;
    if (experienceMode === 'experienced' && expNum <= 0) continue;
    if (minExp !== null && Number.isFinite(minExp) && expNum < minExp) continue;
    if (maxExp !== null && Number.isFinite(maxExp) && expNum > maxExp) continue;

    if (searchQuery) {
      const haystack = [
        cand.name,
        cand.number,
        cand.languages,
        cand.qualification,
        cand.response,
        cand.callStatus,
        cand.location,
        cand.company,
        cand.followUp1,
        cand.followUp2,
        cand.followUp3,
        cand.employee,
      ]
        .map((v) => String(v || '').toLowerCase())
        .join(' | ');
      if (!haystack.includes(searchQuery)) continue;
    }

    matched.push({
      ...cand,
      _isoDate: isoDate,
      _ym: ym,
      _stageLabel: inferCandidateStageLabel(cand),
    });
  }

  matched.sort((a, b) => {
    const dateCmp = String(b._isoDate || '').localeCompare(String(a._isoDate || ''));
    if (dateCmp !== 0) return dateCmp;
    const tA = new Date(a.createdAt || 0).getTime() || 0;
    const tB = new Date(b.createdAt || 0).getTime() || 0;
    return tB - tA;
  });

  if (!dedupeByPhone) {
    return matched;
  }

  const byPhone = new Map();
  const withoutPhone = [];
  for (const row of matched) {
    const phoneKey = normalizePhoneDigits(row.number);
    if (!phoneKey) {
      withoutPhone.push(row);
      continue;
    }
    const prev = byPhone.get(phoneKey);
    if (!prev) {
      byPhone.set(phoneKey, row);
      continue;
    }
    const prevRank = STAGE_RANK[prev._stageLabel] || 0;
    const nextRank = STAGE_RANK[row._stageLabel] || 0;
    if (nextRank > prevRank) {
      byPhone.set(phoneKey, row);
    }
  }
  return [...byPhone.values(), ...withoutPhone];
}

export function buildCandidateFilterSummaryText(filters = {}) {
  const parts = [];
  if (Array.isArray(filters.months) && filters.months.length > 0) {
    parts.push(`Months: ${filters.months.map(formatYmLabel).join(', ')}`);
  } else if (filters.fromDate || filters.toDate) {
    parts.push(`Dates: ${filters.fromDate || '...'} to ${filters.toDate || '...'}`);
  } else {
    parts.push('Months: All Months');
  }
  if (Array.isArray(filters.languages) && filters.languages.length > 0) {
    const modeLabel = filters.languageMode === 'all' ? ' (ALL)' : '';
    parts.push(`Languages${modeLabel}: ${filters.languages.join(', ')}`);
  }
  if (filters.languageSearch) parts.push(`Lang Search: "${filters.languageSearch}"`);
  if (filters.stage && filters.stage !== 'all') parts.push(`Stage: ${filters.stage}`);
  if (Array.isArray(filters.employees) && filters.employees.length > 0) {
    parts.push(`Recruiter: ${filters.employees.join(', ')}`);
  }
  if (Array.isArray(filters.companies) && filters.companies.length > 0) {
    parts.push(`Company: ${filters.companies.join(', ')}`);
  }
  if (filters.companySearch) parts.push(`Company Search: "${filters.companySearch}"`);
  if (Array.isArray(filters.callStatuses) && filters.callStatuses.length > 0) {
    parts.push(`Call Status: ${filters.callStatuses.join(', ')}`);
  }
  if (Array.isArray(filters.qualifications) && filters.qualifications.length > 0) {
    parts.push(`Qualification: ${filters.qualifications.join(', ')}`);
  }
  if (filters.location) parts.push(`Location: "${filters.location}"`);
  if (filters.experienceMode && filters.experienceMode !== 'all') {
    parts.push(`Experience: ${filters.experienceMode}`);
  }
  if (filters.dedupeByPhone) parts.push('Unique Phone Only');
  if (filters.search) parts.push(`Search: "${filters.search}"`);
  return parts.join(' | ');
}

export function formatCandidateExportRows(candidates = []) {
  return (candidates || []).map((c, idx) => {
    const isoDate = c._isoDate || resolveCandidateIsoDate(c);
    const displayDate = isoDate ? formatSheetDateDisplay(isoDate) : String(c.date || '-');
    return {
      slNo: idx + 1,
      date: displayDate,
      isoDate,
      time: String(c.time || '').trim() || '-',
      name: String(c.name || '').trim() || '-',
      number: String(c.number || '').trim() || '-',
      languages: String(c.languages || '').trim() || '-',
      qualification: String(c.qualification || '').trim() || '-',
      experience: Number(c.experience) || 0,
      location: String(c.location || '').trim() || '-',
      company: cleanCompanyToken(c.company) || '-',
      callStatus: String(c.callStatus || '').trim() || '-',
      response: String(c.response || '').trim() || '-',
      stage: c._stageLabel || inferCandidateStageLabel(c),
      followUp1: String(c.followUp1 || '').trim() || '-',
      followUp2: String(c.followUp2 || '').trim() || '-',
      followUp3: String(c.followUp3 || '').trim() || '-',
      employee: String(c.employee || '').trim() || '-',
    };
  });
}

function textCell(val) {
  return { t: 's', v: String(val ?? '-') };
}

function numCell(val) {
  const n = Number(val);
  return { t: 'n', v: Number.isFinite(n) ? n : 0, z: '0.##' };
}

export function buildCandidateExcelBuffer(rows = [], filters = {}) {
  const filterSummary = buildCandidateFilterSummaryText(filters);
  const generatedAt = new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  const headers = [
    'Sl No',
    'Date',
    'Time',
    'Candidate Name',
    'Phone Number',
    'Languages',
    'Qualification',
    'Experience (Yrs)',
    'Location',
    'Company',
    'Call Status',
    'Response',
    'Stage',
    'Follow Up 1',
    'Follow Up 2',
    'Follow Up 3',
    'Recruiter',
  ];

  const aoa = [
    ['CAREER EXPERTS GLOBAL SOLUTIONS - CANDIDATE DATA EXPORT'],
    [`Generated: ${generatedAt}  |  Total Matching Candidates: ${rows.length.toLocaleString('en-IN')}`],
    [`Filters Applied: ${filterSummary}`],
    [],
    headers,
  ];

  for (const r of rows) {
    aoa.push([
      { t: 'n', v: r.slNo, z: '0' },
      textCell(r.date),
      textCell(r.time),
      textCell(r.name),
      textCell(r.number),
      textCell(r.languages),
      textCell(r.qualification),
      numCell(r.experience),
      textCell(r.location),
      textCell(r.company),
      textCell(r.callStatus),
      textCell(r.response),
      textCell(r.stage),
      textCell(r.followUp1),
      textCell(r.followUp2),
      textCell(r.followUp3),
      textCell(r.employee),
    ]);
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: headers.length - 1 } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: headers.length - 1 } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: headers.length - 1 } },
  ];
  ws['!cols'] = [
    { wch: 7 },  // Sl No
    { wch: 12 }, // Date
    { wch: 11 }, // Time
    { wch: 24 }, // Name
    { wch: 15 }, // Phone
    { wch: 22 }, // Languages
    { wch: 16 }, // Qualification
    { wch: 14 }, // Exp
    { wch: 16 }, // Location
    { wch: 18 }, // Company
    { wch: 18 }, // Call Status
    { wch: 26 }, // Response
    { wch: 18 }, // Stage
    { wch: 20 }, // FU1
    { wch: 20 }, // FU2
    { wch: 20 }, // FU3
    { wch: 22 }, // Recruiter
  ];

  // Summary breakdown sheet (Stage & Language counts)
  const stageCounts = {};
  const langCounts = {};
  const companyCounts = {};
  const recruiterCounts = {};
  for (const r of rows) {
    stageCounts[r.stage] = (stageCounts[r.stage] || 0) + 1;
    for (const k of extractCanonicalLanguages(r.languages)) {
      langCounts[k] = (langCounts[k] || 0) + 1;
    }
    if (r.company && r.company !== '-') {
      companyCounts[r.company] = (companyCounts[r.company] || 0) + 1;
    }
    if (r.employee && r.employee !== '-') {
      recruiterCounts[r.employee] = (recruiterCounts[r.employee] || 0) + 1;
    }
  }

  const summaryAoa = [
    ['CANDIDATE EXPORT SUMMARY'],
    [`Generated: ${generatedAt}`, `Total Rows: ${rows.length}`],
    [`Filters: ${filterSummary}`],
    [],
    ['Stage Breakdown', 'Count'],
    ...Object.entries(stageCounts).sort((a, b) => b[1] - a[1]),
    [],
    ['Language Breakdown', 'Count'],
    ...Object.entries(langCounts).sort((a, b) => b[1] - a[1]),
    [],
    ['Top Companies', 'Count'],
    ...Object.entries(companyCounts).sort((a, b) => b[1] - a[1]).slice(0, 30),
    [],
    ['Recruiter Breakdown', 'Count'],
    ...Object.entries(recruiterCounts).sort((a, b) => b[1] - a[1]),
  ];
  const summaryWs = XLSX.utils.aoa_to_sheet(summaryAoa);
  summaryWs['!cols'] = [{ wch: 34 }, { wch: 14 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Candidates');
  XLSX.utils.book_append_sheet(wb, summaryWs, 'Summary');

  const out = XLSX.write(wb, { bookType: 'xlsx', type: 'buffer' });
  return Buffer.from(out);
}

function csvCell(val) {
  const str = String(val ?? '').replace(/\r?\n/g, ' ').trim();
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (safe.includes(',') || safe.includes('"')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function buildCandidateCsvString(rows = []) {
  const headers = [
    'Sl No',
    'Date',
    'Time',
    'Candidate Name',
    'Phone Number',
    'Languages',
    'Qualification',
    'Experience (Yrs)',
    'Location',
    'Company',
    'Call Status',
    'Response',
    'Stage',
    'Follow Up 1',
    'Follow Up 2',
    'Follow Up 3',
    'Recruiter',
  ];
  const lines = [headers.map(csvCell).join(',')];
  for (const r of rows) {
    lines.push(
      [
        r.slNo,
        r.date,
        r.time,
        r.name,
        r.number,
        r.languages,
        r.qualification,
        r.experience,
        r.location,
        r.company,
        r.callStatus,
        r.response,
        r.stage,
        r.followUp1,
        r.followUp2,
        r.followUp3,
        r.employee,
      ]
        .map(csvCell)
        .join(',')
    );
  }
  return `\uFEFF${lines.join('\r\n')}`;
}

export function formatCandidateExportFilename(filters = {}, ext = 'xlsx') {
  const safeExt = String(ext || 'xlsx').replace(/[^a-z0-9]/gi, '').toLowerCase() || 'xlsx';
  const months = Array.isArray(filters.months) ? filters.months : [];
  const tag =
    months.length === 1
      ? months[0]
      : months.length > 1
        ? `${months.length}Months`
        : filters.fromDate && filters.toDate
          ? `${filters.fromDate}_to_${filters.toDate}`
          : 'AllMonths';
  return `CEGS_Candidates_${tag}.${safeExt}`;
}
