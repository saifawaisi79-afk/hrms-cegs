/**
 * Role-aware navbar — single source of truth for CEGS OS routes.
 * Paths match Phase A route map (single routes + nested targets).
 */

export const VIEW_TO_PATH = {
  login: '/login',
  dashboard: '/dashboard',
  users: '/users',
  settings: '/settings',
  employees: '/employees',
  reports: '/reports',
  helpdesk: '/helpdesk',
  profile: '/profile',
  directory: '/directory',
  announcements: '/announcements',
  exit: '/exit',
  notifications: '/notifications',
  recruitment: '/campaign/recruitment',
  campaignHub: '/campaign/hub',
  targets: '/campaign/targets',
  workflows: '/campaign/workflows',
  rewards: '/campaign/rewards',
  jobs: '/campaign/jobs',
  meetings: '/campaign/meetings',
  onboarding: '/campaign/onboarding',
  performance: '/campaign/performance',
  learning: '/campaign/learning',
  timesheets: '/campaign/timesheets',
  ittickets: '/it/support',
  workstation: '/billing/workstation',
  payroll: '/billing/payroll',
  organizations: '/billing/organizations',
  permissions: '/billing/permissions',
  departments: '/billing/departments',
  policies: '/billing/policies',
  integrations: '/billing/integrations',
  auditlogs: '/billing/audit-logs',
  security: '/billing/security',
  attendance: '/billing/attendance',
  leaves: '/billing/leaves',
  documents: '/billing/documents',
  assets: '/billing/assets',
  auditor: '/billing/auditor',
  orgchart: '/admin/orgchart',
  expenses: '/admin/expenses',
  tasks: '/admin/tasks',
  backups: '/admin/backups',
  systemhealth: '/admin/system-health',
  apimonitor: '/admin/api-monitor',
  queryterminal: '/admin/query-terminal',
  ittasks: '/it/tasks',
  adminittasks: '/admin/it-tasks',
  invoiceApprovals: '/approvals/invoices',
};

export const TARGET_SHEETS = [
  { slug: 'calls', label: 'Calls Made', viewKey: 'calls' },
  { slug: 'interviews', label: 'Interviews Scheduled', viewKey: 'interviews' },
  { slug: 'walkins', label: 'Walk-ins Today', viewKey: 'walkins' },
  { slug: 'selected', label: 'Selected Today', viewKey: 'selected' },
  { slug: 'joined', label: 'Joiner Sheet', viewKey: 'joined' },
];

export function pathForView(viewKey) {
  return VIEW_TO_PATH[viewKey] || '/dashboard';
}

/** Portal selection → required Mongo role + post-login home */
export const PORTAL_HOME = {
  employee: { role: 'employee', path: '/dashboard', label: 'Employee Portal' },
  admin: { role: 'admin', path: '/employees', label: 'HR Admin Panel' },
  super_admin: { role: 'super_admin', path: '/dashboard', label: 'Super Admin' },
  finance: { role: 'finance', path: '/finance/invoices', label: 'Finance & Invoices' },
  it_team: { role: 'it_team', path: '/dashboard', label: 'IT Team Portal' },
  IT_TEAM: { role: 'IT_TEAM', path: '/dashboard', label: 'IT Team Portal' },
};

/** Canonical portal normalization (handles IT_TEAM / it_team casing cleanly) */
export function normalizePortal(portal) {
  if (!portal) return '';
  const raw = String(portal).trim();
  if (PORTAL_HOME[raw]) return raw;
  const lower = raw.toLowerCase();
  if (PORTAL_HOME[lower]) return lower;
  return '';
}

export function portalMatchesRole(portal, role) {
  if (!portal) return true;
  const norm = normalizePortal(portal);
  const meta = PORTAL_HOME[norm];
  if (!meta) return false;
  return String(meta.role).toLowerCase() === String(role || '').trim().toLowerCase();
}

export function homePathForPortal(portal) {
  const norm = normalizePortal(portal);
  return (norm && PORTAL_HOME[norm]?.path) || '/dashboard';
}

export function portalLabel(portal) {
  const norm = normalizePortal(portal);
  return (norm && PORTAL_HOME[norm]?.label) || 'workspace';
}

export function portalMismatchMessage(portal) {
  const norm = normalizePortal(portal);
  const rawLabel = (norm && PORTAL_HOME[norm]?.label) || 'selected';
  const cleanLabel = rawLabel.replace(/\s+(portal|panel)$/i, '');
  return `This account isn't registered for the ${cleanLabel} portal. Please sign in through the correct portal.`;
}

/** Allow only safe single-slash internal paths (no open redirects or /login loops). */
export function safeInternalNextPath(rawPath) {
  if (typeof rawPath !== 'string') return null;
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return null;
  }
  const base = trimmed.split('?')[0].split('#')[0];
  if (base === '/login' || base.startsWith('/login/')) {
    return null;
  }
  return trimmed;
}

/** Canonical permission defaults when db.permissions is missing a key */
export const DEFAULT_PERMISSIONS = {
  super_admin: { payroll: true, attendance: true, deleteEmp: true, approveLeave: true, reports: true, onboard: true },
  admin: { payroll: true, attendance: true, deleteEmp: true, approveLeave: false, reports: true, onboard: true },
  manager: { payroll: true, attendance: true, deleteEmp: false, approveLeave: false, reports: true, onboard: false },
  employee: { payroll: true, attendance: false, deleteEmp: false, approveLeave: false, reports: false, onboard: false },
  recruiter: { payroll: true, attendance: false, deleteEmp: false, approveLeave: false, reports: true, onboard: false },
  finance: { payroll: true, attendance: true, deleteEmp: true, approveLeave: false, reports: true, onboard: true },
  it_team: { payroll: true, attendance: false, deleteEmp: false, approveLeave: false, reports: false, onboard: false },
  IT_TEAM: { payroll: true, attendance: false, deleteEmp: false, approveLeave: false, reports: false, onboard: false },
};

function getPermissionRole(u) {
  if (!u) return 'employee';
  const roleLower = String(u.role || '').toLowerCase();
  if (roleLower === 'super_admin') return 'super_admin';
  if (roleLower === 'admin') return 'admin';
  if (roleLower === 'finance') return 'finance';
  if (roleLower === 'it_team') return 'it_team';
  const title = (u.title || u.designation || '').toLowerCase();
  if (title.includes('manager')) return 'manager';
  if (title.includes('recruiter')) return 'recruiter';
  if (title.includes('billing') || title.includes('finance') || title.includes('accounts')) return 'finance';
  return 'employee';
}

export function getUserPerms(user, db) {
  const currentPermRole = getPermissionRole(user);
  const fromDb = db?.permissions && db.permissions[currentPermRole];
  const defaults = DEFAULT_PERMISSIONS[currentPermRole] || DEFAULT_PERMISSIONS.employee;
  return {
    ...defaults,
    ...(fromDb || {}),
    // Strictly only Super Admin can approve or reject leave requests
    approveLeave: String(user?.role || '').toLowerCase() === 'super_admin',
  };
}

/** Super Admin never does personal daily tasks — oversight of all employees only. */
export function isOversightOnly(user) {
  return user?.role === 'super_admin';
}

import { employeeNamesMatch, canonicalRecruiterName } from '@/lib/recruiter-names';

/**
 * Active recruiters for team progress views.
 * Includes employees, finance recruiters, and HR admins (e.g. Madiha Mehak, Nusrath Hussain) who make/manage candidate calls.
 * Super Admin accounts are excluded as oversight-only.
 */
export function getRecruiters(db, candidates = []) {
  const names = [];
  const elevatedNames = [];

  const pushUnique = (list, name) => {
    const raw = String(name || '').trim();
    if (!raw) return;
    if (list.some((n) => employeeNamesMatch(n, raw))) return;
    list.push(raw);
  };

  (db?.users || []).forEach((u) => {
    if (!u?.name) return;
    const name = String(u.name).trim();
    if (!name) return;
    const status = String(u.status || 'active').toLowerCase();
    if (status === 'inactive') return;
    if (u.role === 'super_admin') {
      pushUnique(elevatedNames, name);
      return;
    }
    // Include employees, finance, and HR admins (e.g. Madiha Mehak, Nusrath Hussain)
    pushUnique(names, name);
  });

  (candidates || []).forEach((c) => {
    const name = String(c?.employee || '').trim();
    if (!name) return;
    if (elevatedNames.some((n) => employeeNamesMatch(n, name))) return;
    pushUnique(names, canonicalRecruiterName(name, names));
  });

  return names.sort((a, b) => a.localeCompare(b));
}

/**
 * Build nav groups for header dropdowns based on role.
 */
export function buildNavConfig(user, db) {
  const isSA = user?.role === 'super_admin';
  const isHR = user?.role === 'admin';
  const isFinance = user?.role === 'finance';
  const isIT = (user?.role || '').toLowerCase() === 'it_team';
  const isEmp = !isSA && !isHR && !isFinance && !isIT;
  const isRaheel =
    String(user?.employee_id || user?.eid || '').toUpperCase() === 'EMP0005' ||
    String(user?.name || '').toLowerCase().includes('raheel') ||
    String(user?.email || '').toLowerCase().includes('raheel');
  const perms = getUserPerms(user, db);
  const canAccessReports = perms.reports;
  const canEditAttendance = perms.attendance;
  const canApproveLeaves = perms.approveLeave;
  const canOnboard = !!perms.onboard;

  const main = [];
  const campaign = [];
  const billing = [];

  if (isSA) {
    main.push(
      { href: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
      { href: '/users', label: 'Users', icon: 'users' },
      { href: '/admin/revenue-sheets', label: 'Revenue Sheets', icon: 'trending' },
      { href: '/admin/it-tasks', label: 'IT Team Task Management', icon: 'wrench' },
      { href: '/billing/permissions', label: 'Permissions', icon: 'shield' },
      { href: '/settings', label: 'System Settings', icon: 'settings' },
    );
    campaign.push(
      { href: '/campaign/recruitment', label: 'Recruitment Portal', icon: 'adduser' },
      { href: '/campaign/hub', label: 'Recruitment Performance', icon: 'target' },
      { href: '/campaign/targets', label: 'Targets', icon: 'trending' },
      { href: '/campaign/workflows', label: 'Workflows', icon: 'activity' },
      ...(canOnboard ? [{ href: '/campaign/onboarding', label: 'Onboarding', icon: 'file' }] : []),
      ...(canAccessReports ? [{ href: '/reports', label: 'Reports', icon: 'trending' }] : []),
      { href: '/campaign/rewards', label: 'Rewards & Recognition', icon: 'star' },
      { href: '/campaign/jobs', label: 'Internal Job Portal', icon: 'briefcase' },
      { href: '/campaign/meetings', label: 'CEGS Meet', icon: 'video' },
    );
    billing.push(
      { href: '/billing/workstation', label: 'IT & Dev Workstation', icon: 'help' },
      { href: '/billing/attendance', label: 'Attendance', icon: 'clock' },
      { href: '/billing/leaves', label: 'Leave', icon: 'calendar' },
      { href: '/billing/payroll', label: 'All Staff Payroll Records', icon: 'card' },
      { href: '/billing/organizations', label: 'Organizations', icon: 'building' },
      { href: '/billing/permissions', label: 'Roles & Permissions', icon: 'shield' },
      { href: '/billing/departments', label: 'Departments', icon: 'building' },
      { href: '/billing/policies', label: 'Policies', icon: 'file' },
      { href: '/billing/integrations', label: 'Integrations', icon: 'settings' },
      { href: '/billing/audit-logs', label: 'Audit Logs', icon: 'file' },
      { href: '/billing/security', label: 'Security', icon: 'shield' },
      { href: '/finance/invoices', label: 'Payments & Invoices', icon: 'card' },
      { href: '/approvals/invoices', label: 'Invoice Approvals', icon: 'shield' },
    );
  } else if (isHR) {
    main.push(
      { href: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
      { href: '/employees', label: 'Employees', icon: 'users' },
      { href: '/admin/it-tasks', label: 'IT Team Task Management', icon: 'wrench' },
      { href: '/billing/permissions', label: 'Permissions', icon: 'shield' },
      ...(canAccessReports ? [{ href: '/reports', label: 'Reports', icon: 'trending' }] : []),
      { href: '/helpdesk', label: 'Help Desk', icon: 'help' },
    );
    campaign.push(
      { href: '/campaign/recruitment', label: 'Recruitment Portal', icon: 'adduser' },
      { href: '/campaign/hub', label: 'Recruitment Performance', icon: 'target' },
      { href: '/campaign/targets', label: 'Targets', icon: 'trending' },
      ...(canOnboard ? [{ href: '/campaign/onboarding', label: 'Onboarding', icon: 'file' }] : []),
      { href: '/campaign/performance', label: 'Performance', icon: 'trending' },
      { href: '/campaign/learning', label: 'Training', icon: 'help' },
      { href: '/campaign/rewards', label: 'Rewards & Recognition', icon: 'star' },
      { href: '/campaign/jobs', label: 'Internal Job Portal', icon: 'briefcase' },
      { href: '/campaign/meetings', label: 'CEGS Meet', icon: 'video' },
    );
    billing.push(
      { href: '/billing/workstation', label: 'IT Support & Assets', icon: 'help' },
      { href: '/billing/attendance', label: 'Attendance', icon: 'clock' },
      { href: '/billing/payroll', label: 'My Salary & Payslips', icon: 'card' },
      { href: '/billing/leaves', label: 'Leave', icon: 'calendar' },
      { href: '/finance/invoices', label: 'Payments & Invoices', icon: 'card' },
      { href: '/approvals/invoices', label: 'Invoice Approvals', icon: 'shield' },
      { href: '/billing/documents', label: 'Documents', icon: 'file' },
      { href: '/billing/assets', label: 'Assets', icon: 'monitor' },
      { href: '/billing/auditor', label: 'Compliance', icon: 'shield' },
    );
  } else if (isFinance) {
    main.push(
      { href: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
      { href: '/billing/permissions', label: 'Permissions', icon: 'shield' },
      ...(canAccessReports ? [{ href: '/reports', label: 'Reports', icon: 'trending' }] : []),
      { href: '/helpdesk', label: 'Help Desk', icon: 'help' },
    );
    campaign.push(
      { href: '/finance/invoices', label: 'Finance & Invoices', icon: 'card' },
      { href: '/campaign/recruitment', label: 'Recruitment Portal', icon: 'adduser' },
      { href: '/campaign/hub', label: 'Recruitment Performance', icon: 'target' },
      { href: '/campaign/targets', label: 'Targets', icon: 'trending' },
      { href: '/campaign/performance', label: 'Performance', icon: 'trending' },
      { href: '/campaign/rewards', label: 'Rewards & Recognition', icon: 'star' },
      { href: '/campaign/jobs', label: 'Internal Job Portal', icon: 'briefcase' },
      { href: '/campaign/meetings', label: 'CEGS Meet', icon: 'video' },
    );
    billing.push(
      { href: '/finance/invoices', label: 'Payments & Invoices', icon: 'card' },
      { href: '/approvals/invoices', label: 'Invoice Approvals', icon: 'shield' },
      { href: '/billing/attendance', label: 'Attendance', icon: 'clock' },
      { href: '/billing/payroll', label: 'My Salary & Payslips', icon: 'card' },
      { href: '/billing/leaves', label: 'Leave', icon: 'calendar' },
      { href: '/billing/documents', label: 'Documents', icon: 'file' },
      { href: '/billing/assets', label: 'Assets', icon: 'monitor' },
    );
  } else if (isIT) {
    main.push(
      { href: '/dashboard', label: 'IT Dashboard', icon: 'dashboard' },
      { href: '/it/tasks', label: 'My Daily Tasks', icon: 'activity' },
      { href: '/profile', label: 'My Profile', icon: 'users' },
      { href: '/directory', label: 'Directory', icon: 'users' },
      { href: '/announcements', label: 'Announcements', icon: 'bell' },
      { href: '/helpdesk', label: 'Help Desk', icon: 'help' },
      { href: '/exit', label: 'Exit', icon: 'logout' },
    );
    campaign.push(
      { href: '/campaign/meetings', label: 'CEGS Meet', icon: 'video' },
      { href: '/campaign/jobs', label: 'Internal Job Portal', icon: 'briefcase' },
      { href: '/campaign/learning', label: 'Learning & Dev', icon: 'help' },
      { href: '/campaign/timesheets', label: 'Timesheets', icon: 'file' },
      { href: '/campaign/rewards', label: 'Rewards & Recognition', icon: 'star' },
    );
    billing.push(
      { href: '/it/tasks', label: 'My Daily Tasks', icon: 'activity' },
      { href: '/billing/attendance', label: 'Attendance', icon: 'clock' },
      { href: '/billing/leaves', label: 'Leave Management', icon: 'calendar' },
      { href: '/billing/payroll', label: 'My Payroll & Payslips', icon: 'card' },
      { href: '/billing/documents', label: 'Documents', icon: 'file' },
      { href: '/billing/assets', label: 'My Assets', icon: 'monitor' },
      { href: '/it/support', label: 'Workstation & IT Support', icon: 'help' },
    );
  } else if (isEmp) {
    main.push(
      { href: '/dashboard', label: 'Dashboard', icon: 'dashboard' },
      ...(isRaheel ? [{ href: '/approvals/invoices', label: 'Invoice Approvals', icon: 'shield' }] : []),
      { href: '/profile', label: 'My Profile', icon: 'users' },
      { href: '/directory', label: 'Directory', icon: 'users' },
      { href: '/announcements', label: 'Announcements', icon: 'bell' },
      { href: '/helpdesk', label: 'Help Desk', icon: 'help' },
      { href: '/exit', label: 'Exit', icon: 'logout' },
    );
    campaign.push(
      { href: '/campaign/recruitment', label: 'Recruitment Portal', icon: 'adduser' },
      { href: '/campaign/hub', label: 'Recruitment Performance', icon: 'target' },
      { href: '/campaign/targets', label: 'Recruitment Targets', icon: 'adduser' },
      ...(isRaheel ? [{ href: '/approvals/invoices', label: 'Invoice Approvals', icon: 'shield' }] : []),
      { href: '/campaign/performance', label: 'Performance', icon: 'trending' },
      { href: '/campaign/learning', label: 'Learning', icon: 'help' },
      { href: '/campaign/timesheets', label: 'Timesheets', icon: 'file' },
      ...(canAccessReports ? [{ href: '/reports', label: 'Reports', icon: 'trending' }] : []),
      { href: '/campaign/rewards', label: 'Rewards & Recognition', icon: 'star' },
      { href: '/campaign/jobs', label: 'Internal Job Portal', icon: 'briefcase' },
      { href: '/campaign/meetings', label: 'CEGS Meet', icon: 'video' },
    );
    billing.push(
      ...(isRaheel
        ? [
            { href: '/approvals/invoices', label: 'Invoice Approvals', icon: 'shield' },
            { href: '/finance/invoices', label: 'Payments & Invoices', icon: 'card' },
          ]
        : []),
      { href: '/it/support', label: 'IT & Dev Support', icon: 'help' },
      { href: '/billing/payroll', label: 'My Payroll & Payslips', icon: 'card' },
      { href: '/billing/attendance', label: 'Attendance', icon: 'clock' },
      { href: '/billing/leaves', label: 'Leave', icon: 'calendar' },
      { href: '/billing/documents', label: 'Documents', icon: 'file' },
      { href: '/billing/assets', label: 'Assets', icon: 'monitor' },
    );
  }

  return {
    main,
    campaign,
    billing,
    itSupport: { href: '/it/support', label: 'IT Cell Support', icon: 'help' },
    perms,
    roles: { isSA, isHR, isFinance, isIT, isEmp },
  };
}

export function isNavGroupActive(pathname, items) {
  if (!pathname || !items?.length) return false;
  return items.some((item) => pathname === item.href || pathname.startsWith(item.href + '/'));
}
