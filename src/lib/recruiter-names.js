/**
 * Recruiter / employee name matching for candidate sheets.
 * Login names and sheet "employee" cells often differ (Aswin vs ASHWIN P),
 * while shared given/honorific prefixes (Mohammed, Syed, Abdul, ...) must never
 * merge distinct staff members.
 */

const TOKEN_ALIASES = {
  aswin: 'ashwin',
  ashwin: 'ashwin',
  ashwinp: 'ashwin',
  aswinp: 'ashwin',
  nushrath: 'nusrath',
  nusrath: 'nusrath',
  beagum: 'begum',
  begum: 'begum',
  mohammad: 'mohammed',
  muhammad: 'mohammed',
  mohammed: 'mohammed',
  mohd: 'mohammed',
  md: 'mohammed',
  shaikh: 'shaik',
  sheikh: 'shaik',
  shaik: 'shaik',
};

// Common shared first names / honorifics / patronymics that must not identify a person on their own.
const SHARED_PREFIX_TOKENS = new Set([
  'mohammed',
  'syed',
  'abdul',
  'shaik',
  'ahmed',
  'ahmad',
  'khan',
  'kumar',
  'singh',
  'ali',
  'mr',
  'mrs',
  'ms',
  'miss',
]);

export function normalizePersonName(name) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function parseNameTokens(name) {
  const cleaned = normalizePersonName(name)
    .replace(/[.\-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return { words: [], initials: [], distinctive: [] };

  const words = [];
  const initials = [];
  for (const raw of cleaned.split(' ').filter(Boolean)) {
    const mapped = TOKEN_ALIASES[raw] || raw;
    if (mapped.length === 1) {
      initials.push(mapped);
    } else {
      words.push(mapped);
    }
  }
  const distinctive = words.filter((w) => !SHARED_PREFIX_TOKENS.has(w));
  return { words, initials, distinctive };
}

function isTokenSubset(subset, superset) {
  const set = new Set(superset);
  return subset.every((t) => set.has(t));
}

export function employeeNamesMatch(a, b) {
  const x = normalizePersonName(a);
  const y = normalizePersonName(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (x.replace(/[\s.\-_]/g, '') === y.replace(/[\s.\-_]/g, '')) return true;

  const px = parseNameTokens(x);
  const py = parseNameTokens(y);

  // Never match on shared prefixes alone (e.g., "Mohammed" vs "Mohammed raheel").
  if (px.distinctive.length === 0 || py.distinctive.length === 0) {
    return false;
  }

  // If both include single-letter initials and share none (e.g., "Ashwin P" vs "Ashwin R"), reject.
  if (px.initials.length > 0 && py.initials.length > 0) {
    const hasCommonInitial = px.initials.some((ch) => py.initials.includes(ch));
    if (!hasCommonInitial) return false;
  }

  // Every distinctive (non-prefix) token of the shorter form must match the longer form.
  const [dShort, dLong] =
    px.distinctive.length <= py.distinctive.length
      ? [px.distinctive, py.distinctive]
      : [py.distinctive, px.distinctive];
  if (!isTokenSubset(dShort, dLong)) return false;

  // When both have >= 2 multi-char words, ensure no conflicting prefix (e.g., "Abdul Raheel" vs "Mohammed Raheel").
  if (px.words.length >= 2 && py.words.length >= 2) {
    const [wShort, wLong] =
      px.words.length <= py.words.length ? [px.words, py.words] : [py.words, px.words];
    if (!isTokenSubset(wShort, wLong)) return false;
  }

  return true;
}

/** Prefer the HR directory spelling when two labels are the same person. */
export function canonicalRecruiterName(name, knownNames = []) {
  const raw = String(name || '').trim();
  if (!raw) return '';
  const norm = normalizePersonName(raw);
  const exact = (knownNames || []).find((n) => normalizePersonName(n) === norm);
  if (exact) return exact;
  const hit = (knownNames || []).find((n) => employeeNamesMatch(n, raw));
  return hit || raw;
}
