/**
 * Pure helpers to validate Weekly Update candidate selections and pre-populate
 * a Generate Invoice draft without saving or submitting automatically.
 */

export function normalizeFinanceClientName(rawName) {
  if (!rawName) return '';
  const trimmed = String(rawName).trim().replace(/\s+/g, ' ');
  const lower = trimmed.toLowerCase();

  if (lower.startsWith('ison') || lower.includes('ison xperiences')) {
    return 'ISON XPERIENCES INDIA PRIVATE LIMITED';
  }
  if (
    lower.includes('five splash') ||
    lower.includes('fivesplash') ||
    lower.includes('fives digital') ||
    lower.includes('fivesdigital') ||
    lower.includes('five s digital')
  ) {
    return 'Five Splash Infotech Pvt. Ltd- Bangalore';
  }
  if (
    lower.includes('altruist') &&
    (lower.includes('gb') || lower.includes('garvebhavi') || lower.includes('begur'))
  ) {
    return 'Altruist GB';
  }
  if (lower.includes('altruist')) {
    return 'Altruist Technologies Pvt. Ltd.';
  }
  if (
    lower.includes('one point one') ||
    lower.includes('1point1') ||
    lower.includes('onepointone') ||
    lower === '1 point 1'
  ) {
    return 'One Point One Solutions Ltd';
  }
  if (lower.includes('radical minds') || lower.includes('radicalminds') || lower === 'radical') {
    return 'Radical Minds Technologies Pvt Ltd';
  }
  if (lower.includes('startek')) {
    return 'Startek';
  }
  if (lower === 'apex' || lower.includes('apex corp')) {
    return 'Apex Corp';
  }
  if (lower.includes('nexus media')) {
    return 'Nexus Media';
  }
  if (lower.includes('starlight tech')) {
    return 'Starlight Tech';
  }
  if (lower.includes('techcorp')) {
    return 'TechCorp Solutions';
  }
  if (lower.includes('cegs global') || lower === 'cegs') {
    return 'CEGS Global';
  }
  if (lower === 'codevate') {
    return 'Codevate';
  }
  return trimmed;
}

export function isCandidateEmpIdMissing(empId) {
  const clean = String(empId ?? '').trim().toUpperCase();
  return !clean || clean === 'PENDING' || clean === 'NA' || clean === '-';
}

/**
 * Validates selected Weekly Update candidates before loading them into the Generate Invoice form.
 */
export function validateWeeklyCandidatesForInvoice(selectedCandidates, options = {}) {
  const normFn = options.normalizeClientName || normalizeFinanceClientName;
  const list = Array.isArray(selectedCandidates) ? selectedCandidates : [];

  if (list.length === 0) {
    return {
      ok: false,
      reason: 'empty',
      error: 'Please select at least one candidate to raise a bill.',
    };
  }

  const inactive = list.filter(
    (c) => c?.empStatus !== 'ACTIVE' || c?.billingStatus === 'Dropped / Inactive'
  );
  if (inactive.length > 0) {
    return {
      ok: false,
      reason: 'inactive',
      error: `${inactive.length} candidate(s) are INACTIVE / DROPPED in Joiner Sheet and cannot be billed.`,
    };
  }

  const alreadyMoved = list.filter((c) => c?.billingStatus === 'Moved to Bill Raised');
  if (alreadyMoved.length > 0) {
    return {
      ok: false,
      reason: 'already_billed',
      error: `${alreadyMoved.length} selected candidate(s) are already in Bill Raised.`,
    };
  }

  const companyLabelsByKey = new Map();
  for (const c of list) {
    const label = normFn(c?.client || c?.rawCompany || '') || 'Unknown Company';
    companyLabelsByKey.set(label.toLowerCase(), label);
  }

  if (companyLabelsByKey.size > 1) {
    const names = Array.from(companyLabelsByKey.values()).join(', ');
    return {
      ok: false,
      reason: 'mixed_companies',
      error: `Selected candidates belong to different companies (${names}). Please select candidates from a single company to prepare one invoice.`,
    };
  }

  const normalizedClient = Array.from(companyLabelsByKey.values())[0] || '';
  const missingEmpIdCount = list.filter((c) => isCandidateEmpIdMissing(c?.empId)).length;

  return {
    ok: true,
    normalizedClient,
    missingEmpIdCount,
    needsConfirmEmpId: missingEmpIdCount > 0,
    candidates: list,
  };
}

/**
 * Builds an unsaved Generate Invoice form payload from one or more Weekly Update candidates.
 * Uses pre-GST baseRate for each row so the modal adds SGST (9%) + CGST (9%) accurately once.
 */
export function buildInvoiceFormDraftFromWeeklyCandidates(selectedCandidates, context = {}) {
  const list = Array.isArray(selectedCandidates) ? selectedCandidates : [];
  if (list.length === 0) return null;

  const normFn = context.normalizeClientName || normalizeFinanceClientName;
  const getTemplateFn = context.getClientTemplate;
  const clientConfigs = context.clientConfigs || {};
  const getCompanyProcessesFn = context.getCompanyProcesses || (() => []);
  const getProcessRateFn = context.getProcessPayoutAmount || (() => 0);
  const numberToWordsFn = context.numberToWordsINR || ((amt) => `INR ${Number(amt || 0).toLocaleString('en-IN')} only.`);
  const availableClientOptions = Array.isArray(context.availableClientOptions) ? context.availableClientOptions : [];

  const first = list[0];
  const rawCompany = first?.client || first?.rawCompany || '';
  let resolvedClient = normFn(rawCompany) || String(rawCompany).trim();

  // Match case-insensitively with an existing option in Client / Company dropdown if present
  const matchedExistingOption = availableClientOptions.find(
    (opt) => opt.toLowerCase() === resolvedClient.toLowerCase()
  );
  if (matchedExistingOption) {
    resolvedClient = matchedExistingOption;
  }

  const tmpl = getTemplateFn ? getTemplateFn(resolvedClient) : 'GST_INV_1';
  const cfg = clientConfigs[tmpl] || {};
  const isAltruist = tmpl === 'ALTRUIST' || tmpl === 'ALTRUIST_GB';
  const companyProcesses = getCompanyProcessesFn(resolvedClient) || [];

  const items = list.map((cand, idx) => {
    const empIdClean = isCandidateEmpIdMissing(cand?.empId)
      ? ''
      : String(cand.empId).trim().toUpperCase();

    const rawProc = String(cand?.process || '').trim();
    const matchedProcObj = companyProcesses.find(
      (p) => p.name.toLowerCase() === rawProc.toLowerCase()
    );
    const processLob = matchedProcObj ? matchedProcObj.name : rawProc;

    const baseRate = Number(cand?.baseRate);
    const procRate = Number(getProcessRateFn(resolvedClient, processLob));
    const fallbackFromBi = Number(cand?.bi) > 0 ? Math.round(Number(cand.bi) / 1.18) : 0;
    const rate =
      Number.isFinite(baseRate) && baseRate > 0
        ? Math.round(baseRate)
        : Number.isFinite(procRate) && procRate > 0
        ? Math.round(procRate)
        : fallbackFromBi;

    return {
      sno: String(idx + 1).padStart(2, '0'),
      empId: empIdClean,
      employeeName: String(cand?.candidateName || '').trim(),
      phone: String(cand?.phone || '').trim(),
      designation: isAltruist ? 'Business AssociateOperation.' : '',
      status: cand?.empStatus === 'INACTIVE' ? 'Inactive' : 'Active',
      doj: String(cand?.joiningDate || '').trim(),
      processLob,
      sacCode: isAltruist ? 'BPO' : '99851',
      ratePerSeat: rate,
      amount: rate,
      ...(cand?.overlayId || cand?.candidateId
        ? { joinerId: String(cand.overlayId || cand.candidateId).trim() }
        : {}),
    };
  });

  const basicAmount = items.reduce((sum, it) => sum + (Number(it.amount) || Number(it.ratePerSeat) || 0), 0);
  const sgstAmount = Math.round(basicAmount * 0.09);
  const cgstAmount = Math.round(basicAmount * 0.09);
  const totalAmount = basicAmount + sgstAmount + cgstAmount;
  const companyBadge = cfg.badge || resolvedClient || 'Client';

  return {
    client: resolvedClient,
    invoiceNo: context.nextInvoiceNo || 'INV-001',
    poNo: '',
    projectMilestone: `${companyBadge} Placement & Seat Billing (${items.length} ${items.length === 1 ? 'Seat' : 'Seats'})`,
    basicAmount,
    sgstAmount,
    cgstAmount,
    amount: String(totalAmount),
    amountInWords: numberToWordsFn(totalAmount),
    dueDate: '30 days',
    placeOfService: 'Bangalore',
    status: 'Pending',
    notes: `${companyBadge} official billing invoice (${items.length} ${items.length === 1 ? 'candidate' : 'candidates'}).`,
    items,
    templateType: tmpl,
    clientAddress: cfg.defaultAddress || '',
    clientGstin: cfg.defaultGstin || '',
    clientState: 'Karnataka',
    clientStateCode: '29',
    signatureImage: context.signatureImage || '',
  };
}

export function getClientSelectOptions(activeClient, availableClientOptions = []) {
  const base = Array.isArray(availableClientOptions) ? availableClientOptions : [];
  const active = String(activeClient || '').trim();
  if (active && !base.some((c) => c.toLowerCase() === active.toLowerCase())) {
    return [active, ...base];
  }
  return base;
}
