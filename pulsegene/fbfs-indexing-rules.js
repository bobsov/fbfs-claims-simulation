/*
 * FBFS mailroom indexing rules.
 * Plain JS with no imports: the PulseGene build script embeds this file in Transform nodes,
 * and the unit tests load it with require().
 */

const FBFS_DOC_RULES = {
  SIGNED_DOMESTIC_RETURN_RECEIPT: { category: 'Misc', priority: 'Medium', owner: 'claim', linePreference: /collision|comprehensive|property damage/i },
  VEHICLE_TITLE: { category: 'Title', priority: 'Medium', owner: 'claim', linePreference: /collision|comprehensive|property damage/i },
  MEDICAL_BILL: { category: 'Med Bill', priority: 'High', owner: 'line', linePreference: /personal injury protection|medical payments|work comp/i },
  MEDICAL_REPORT: { category: 'Med Report/Rcd', priority: 'Medium', owner: 'line', linePreference: /personal injury protection|medical payments|work comp/i },
  PIP_BENEFITS_APPLICATION: { category: 'PIP Benefits Application', priority: 'Medium', owner: 'line', linePreference: /personal injury protection/i },
  MEDICAL_AUTHORIZATION: { category: 'Medical Authorization', priority: 'Medium', owner: 'line', linePreference: /personal injury protection|medical payments|work comp/i },
  // Checks: expedited path - handling priority 1, 3-hour SLA, subrogation work group.
  SUBROGATION_CHECK: { category: 'Subrogation', priority: 'High', owner: 'queue', queue: 'Work Group-Subrogation', slaHours: 3, handlingPriority: 1, linePreference: /collision|comprehensive|property damage/i },
};

// FBFS handling priority (1 = most urgent) from mailroom barcodes / cover sheets, by prefix.
const FBFS_BARCODE_PRIORITY = [
  { prefix: 'CHK', priority: 1, label: 'Annuity & Checks' },
  { prefix: 'ANN', priority: 1, label: 'Annuity & Checks' },
  { prefix: 'LAPP', priority: 2, label: 'Life Applications' },
  { prefix: 'NB', priority: 3, label: 'New Business' },
  { prefix: 'PAYC', priority: 4, label: 'Payment contracts' },
  { prefix: 'PSC', priority: 5, label: 'Policy service changes' },
];
const FBFS_DEFAULT_HANDLING = { priority: 5, label: 'Policy service changes' };

/** Handling priority for a document: barcode on its pages first, then the document type, then the default. */
function fbfsHandlingPriority(docType, barcodes) {
  for (const b of barcodes || []) {
    const rule = FBFS_BARCODE_PRIORITY.find((r) => String(b.text || '').toUpperCase().startsWith(r.prefix));
    if (rule) return { priority: rule.priority, label: rule.label, source: `barcode ${b.text}` };
  }
  const t = FBFS_DOC_RULES[docType];
  if (t && t.handlingPriority) return { priority: t.handlingPriority, label: 'Annuity & Checks', source: 'document type' };
  return { ...FBFS_DEFAULT_HANDLING, source: 'default' };
}

const FBFS_MIN_CONFIDENCE = 0.75;
const SMALL_WORDS = new Set(['of', 'and', 'the', 'for', 'at', 'in', 'on']);

function fbfsTitleCase(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .map((w, i) => (i > 0 && SMALL_WORDS.has(w) ? w : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(' ');
}

/** Normalises a claim number read from a document; maps common OCR confusions in the digit positions. */
function fbfsNormalizeClaimNumber(raw) {
  if (!raw) return null;
  const s = String(raw).toUpperCase().replace(/[^A-Z0-9]/g, '');
  const m = s.match(/([A-Z])([0-9OILS]{6})([A-Z])([0-9OILS]{2})/);
  if (!m) return null;
  const digits = (d) => d.replace(/O/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5');
  return `${m[1]}${digits(m[2])}${m[3]}${digits(m[4])}`;
}

/** A684174C00 -> { base: 'A684174', lob: 'C', lineDigits: '00', claimLevel: true } */
function fbfsParseClaimNumber(raw) {
  const n = fbfsNormalizeClaimNumber(raw);
  if (!n) return null;
  const lineDigits = n.slice(8, 10);
  const lob = n.charAt(7);
  return {
    normalized: n,
    base: n.slice(0, 7),
    lob,
    lobName: { C: 'Commercial', P: 'Personal Lines', W: 'Workers Compensation' }[lob] || 'Unknown',
    lineDigits,
    claimLevel: lineDigits === '00',
  };
}

/** Accepts MM/DD/YYYY, M/D/YY, YYYY-MM-DD, "NOV 17 2026" or "20261120". */
function fbfsParseDate(value) {
  if (!value) return null;
  const s = String(value).trim().toUpperCase();
  const months = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  let m;
  if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return { y: +m[1], m: +m[2], d: +m[3] };
  if ((m = s.match(/^(\d{4})(\d{2})(\d{2})$/))) return { y: +m[1], m: +m[2], d: +m[3] };
  if ((m = s.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})/))) return { y: m[3].length === 2 ? 2000 + +m[3] : +m[3], m: +m[1], d: +m[2] };
  if ((m = s.match(/^([A-Z]{3})[A-Z]*\.?\s+(\d{1,2}),?\s+(\d{4})/)) && months[m[1]]) return { y: +m[3], m: months[m[1]], d: +m[2] };
  return null;
}

const fbfsLongDate = (p) => (p ? `${String(p.m).padStart(2, '0')}/${String(p.d).padStart(2, '0')}/${p.y}` : '');
const fbfsShortDate = (p) => (p ? `${p.m}.${p.d}.${String(p.y).slice(-2)}` : '');

function fbfsNameParts(full) {
  const s = String(full || '').toUpperCase().replace(/[^A-Z,\-\s]/g, ' ').trim();
  if (!s) return { first: '', last: '' };
  if (s.includes(',')) {
    const [last, rest] = s.split(',');
    return { last: last.trim(), first: (rest || '').trim().split(/\s+/)[0] || '' };
  }
  const parts = s.split(/\s+/);
  return { first: parts[0], last: parts[parts.length - 1] };
}

function fbfsNamesMatch(doc, claimantName) {
  const c = fbfsNameParts(claimantName);
  const last = String(doc.last || '').toUpperCase().trim();
  const first = String(doc.first || '').toUpperCase().trim();
  if (!last) return false;
  return c.last === last && (!first || c.first === first);
}

function fbfsReceivedDate(fileName, fallbackIso) {
  const m = String(fileName || '').match(/(20\d{2})(\d{2})(\d{2})/);
  if (m) return fbfsLongDate({ y: +m[1], m: +m[2], d: +m[3] });
  const d = fallbackIso ? new Date(fallbackIso) : new Date();
  return fbfsLongDate({ y: d.getFullYear(), m: d.getMonth() + 1, d: d.getDate() });
}

/**
 * Step 1 (after ScribeGene split_pdf): pair each split_results entry (classification + extracted fields)
 * with its split file, and let a medical report inherit provider/date of service from the bill it came with.
 */
function prepareDocuments(splitResponse, intake, barcodeResponse) {
  const barcodes = Array.isArray(barcodeResponse && barcodeResponse.barcodes) ? barcodeResponse.barcodes : [];
  const plan = Array.isArray(splitResponse && splitResponse.split_results) ? splitResponse.split_results : [];
  const files = Array.isArray(splitResponse && splitResponse.split_files) ? splitResponse.split_files : [];
  const sourceName = (intake && intake.fileName) || '';
  const receivedDate = fbfsReceivedDate(sourceName, intake && intake.receivedAt);

  const documents = plan.map((p, i) => {
    const file = files.find((f) => f.start_page === p.start_page && f.end_page === p.end_page) || files[i] || {};
    const parsed = fbfsParseClaimNumber(p.claim_number);
    return {
      index: i + 1,
      docType: String(p.doc_type || 'OTHER').toUpperCase(),
      pages: `${p.start_page}-${p.end_page}`,
      pageCount: p.end_page - p.start_page + 1,
      claimNumberRaw: p.claim_number || null,
      claimNumber: parsed ? parsed.normalized : null,
      subject: { last: p.subject_last_name || '', first: p.subject_first_name || '' },
      signaturePresent: p.signature_present === true,
      deliveryDate: p.delivery_date || null,
      vehicle: { year: p.vehicle_year || '', make: p.vehicle_make || '', model: p.vehicle_model || '', vin: p.vin || '' },
      providerName: p.provider_name || '',
      dateOfService: p.date_of_service || null,
      totalCharge: p.total_charge == null ? null : p.total_charge,
      check: { payer: p.check_payer || '', payee: p.check_payee || '', amount: p.check_amount == null ? null : Number(p.check_amount), number: p.check_number || '', date: p.check_date || null },
      barcodes: barcodes.filter((b) => b.page >= p.start_page && b.page <= p.end_page).map((b) => ({ page: b.page, format: b.format, text: b.text })),
      isWorkersComp: p.is_workers_comp === true,
      confidence: typeof p.confidence === 'number' ? p.confidence : 0.5,
      evidence: p.evidence || '',
      receivedDate,
      sourceFileName: sourceName,
      file: { url: file.file_url || (intake && intake.fileUrl) || '', name: file.filename || sourceName, id: file.file_id || '' },
    };
  });

  for (const doc of documents) doc.handling = fbfsHandlingPriority(doc.docType, doc.barcodes);
  // Expedited path: most urgent first (stable, so equal priorities keep scan order).
  documents.sort((a, b) => a.handling.priority - b.handling.priority || a.index - b.index);

  for (const doc of documents.filter((d) => d.docType === 'MEDICAL_REPORT')) {
    const bill = documents.find(
      (b) =>
        b.docType === 'MEDICAL_BILL' &&
        (b.claimNumber && doc.claimNumber ? b.claimNumber.slice(0, 7) === doc.claimNumber.slice(0, 7) : true) &&
        String(b.subject.last).toUpperCase() === String(doc.subject.last).toUpperCase(),
    );
    if (bill) {
      doc.providerName = bill.providerName || doc.providerName;
      doc.dateOfService = bill.dateOfService || doc.dateOfService;
      doc.claimNumber = doc.claimNumber || bill.claimNumber;
      doc.companionOf = bill.index;
    }
  }

  for (const doc of documents) {
    const q = [];
    if (doc.claimNumber) q.push(`claimNumber=${encodeURIComponent(doc.claimNumber)}`);
    if (doc.subject.last) q.push(`lastName=${encodeURIComponent(doc.subject.last)}`);
    if (doc.subject.first) q.push(`firstName=${encodeURIComponent(doc.subject.first)}`);
    doc.lookupQuery = q.join('&');
  }

  return { sourceFileName: sourceName, receivedDate, totalPages: splitResponse && splitResponse.total_pages, documentCount: documents.length, documents };
}

function fbfsPickLine(lines, preference) {
  if (lines.length === 1) return lines[0];
  const preferred = lines.filter((l) => preference.test(l.coverage));
  if (preferred.length === 1) return preferred[0];
  const collision = preferred.filter((l) => /collision/i.test(l.coverage));
  return collision.length === 1 ? collision[0] : null;
}

/**
 * Step 2 (per document): resolve claim + claimant line from the claims-system lookup and
 * build the File Note and the "Review File Note" activity update the FBFS rules ask for.
 */
function applyIndexingRules(doc, lookup) {
  const exceptions = [];
  const warnings = [];
  const rule = FBFS_DOC_RULES[doc.docType];
  const claims = (lookup && lookup.claims) || [];
  const parsed = fbfsParseClaimNumber(doc.claimNumber);

  if (!rule) exceptions.push(`No FBFS indexing rule for document type ${doc.docType}`);
  if (doc.confidence < FBFS_MIN_CONFIDENCE) exceptions.push(`Low extraction confidence (${doc.confidence})`);
  if (!parsed) warnings.push('No claim number on the document; searched by last/first name');

  let claim = null;
  if (claims.length === 1) claim = claims[0];
  else if (claims.length > 1) exceptions.push(`Name search matched ${claims.length} claims: ${claims.map((c) => c.claimNumber).join(', ')}`);
  else exceptions.push(parsed ? `Claim ${parsed.normalized} not found in the claims system` : 'Claim not found by claim number or name');
  if (claim && lookup.matchedBy === 'name') warnings.push(`Claim ${claim.claimNumber} found by name search`);

  let claimant = null;
  let line = null;
  if (claim && rule) {
    const all = claim.claimants.flatMap((c) => c.lines.map((l) => ({ claimant: c, line: l })));
    if (parsed && !parsed.claimLevel) {
      const hit = all.find((x) => x.line.lineNumber === parsed.lineDigits);
      if (hit) {
        claimant = hit.claimant;
        line = hit.line;
        if (doc.subject.last && !fbfsNamesMatch(doc.subject, claimant.name)) {
          exceptions.push(`Line ${parsed.lineDigits} belongs to ${claimant.name}, but the document names ${doc.subject.first} ${doc.subject.last}`);
        }
      } else {
        warnings.push(`Line ${parsed.lineDigits} from the claim number is not on ${claim.claimNumber}; matched by name`);
      }
    }
    if (!line) {
      const named = claim.claimants.filter((c) => fbfsNamesMatch(doc.subject, c.name));
      const candidates = named.length ? named : claim.claimants.length === 1 ? claim.claimants : [];
      if (candidates.length === 1) {
        claimant = candidates[0];
        line = fbfsPickLine(claimant.lines, rule.linePreference);
        if (!line) exceptions.push(`${claimant.name} has ${claimant.lines.length} lines; none clearly fits ${doc.docType}`);
      } else {
        exceptions.push(
          candidates.length > 1
            ? `More than one claimant named ${doc.subject.last} on ${claim.claimNumber}`
            : `No claimant on ${claim.claimNumber} matches ${doc.subject.first} ${doc.subject.last}`.trim(),
        );
      }
    }
  }

  if (line && line.status === 'Closed') warnings.push(`Line ${line.lineNumber} (${line.coverage}) is Closed - review whether it needs to be reopened`);
  if (doc.docType === 'VEHICLE_TITLE' && line && doc.vehicle.model && line.vehicle && !line.vehicle.toUpperCase().includes(String(doc.vehicle.model).toUpperCase())) {
    warnings.push(`Title vehicle ${doc.vehicle.year} ${doc.vehicle.make} ${doc.vehicle.model} differs from line vehicle ${line.vehicle}`);
  }

  const isWorkComp = (parsed && parsed.lob === 'W') || (claim && /workers comp/i.test(claim.claimType)) || doc.isWorkersComp;
  const provider = fbfsTitleCase(doc.providerName);
  const dos = fbfsParseDate(doc.dateOfService);
  const vehicle = [doc.vehicle.year, fbfsTitleCase(doc.vehicle.make), fbfsTitleCase(doc.vehicle.model)].filter(Boolean).join(' ');
  let subject = '';
  let attachmentName = '';
  switch (doc.docType) {
    case 'SIGNED_DOMESTIC_RETURN_RECEIPT': {
      const delivered = fbfsLongDate(fbfsParseDate(doc.deliveryDate)) || doc.receivedDate;
      subject = `${doc.signaturePresent ? 'Signed' : 'Unsigned'} Domestic Return Receipt Received ${delivered}`;
      attachmentName = 'SDRR';
      break;
    }
    case 'VEHICLE_TITLE':
      subject = `Title for ${vehicle}`;
      attachmentName = `${vehicle} - Title`;
      break;
    case 'MEDICAL_BILL':
      subject = `Med Bill-${provider}-${fbfsShortDate(dos)}`;
      attachmentName = isWorkComp ? subject : 'Med Bill';
      break;
    case 'MEDICAL_REPORT':
      subject = `Med Rpt-${provider}-${fbfsShortDate(dos)}`;
      attachmentName = 'Med Rpt';
      break;
    case 'PIP_BENEFITS_APPLICATION':
      subject = `Completed PIP Application Received ${doc.receivedDate}`;
      attachmentName = 'PIP Application';
      break;
    case 'MEDICAL_AUTHORIZATION':
      subject = `Completed Med Auth Form Received ${doc.receivedDate}`;
      attachmentName = 'Med Auth';
      break;
    case 'SUBROGATION_CHECK': {
      const c = doc.check || {};
      const amount = typeof c.amount === 'number' && Number.isFinite(c.amount) ? `$${c.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '';
      subject = `Subro Check Received-${fbfsTitleCase(c.payer)}-${amount}${c.number ? `-#${c.number}` : ''}`;
      attachmentName = 'Subro Check';
      if (!c.payer || !amount) exceptions.push('Check payer or amount could not be read');
      break;
    }
    default:
      subject = `Unindexed document - ${doc.docType}`;
      attachmentName = doc.file.name || 'Document';
  }
  if ((doc.docType === 'MEDICAL_BILL' || doc.docType === 'MEDICAL_REPORT') && (!provider || !dos)) {
    exceptions.push('Provider name or date of service could not be read');
  }

  // FBFS: WC and non-medical documents go to the Claim Owner; Personal Lines medical documents go to the Med Pay/PIP Line Owner.
  const performer = claim
    ? rule && rule.owner === 'queue' ? rule.queue : rule && rule.owner === 'line' && !isWorkComp && line ? line.lineOwner : claim.owner
    : null;
  const decision = exceptions.length ? 'REVIEW' : 'AUTO';

  return {
    decision,
    exceptions,
    warnings,
    docType: doc.docType,
    pages: doc.pages,
    claimNumber: claim ? claim.claimNumber : parsed ? parsed.normalized : null,
    claimNumberOnDocument: doc.claimNumberRaw,
    lob: parsed ? parsed.lobName : isWorkComp ? 'Workers Compensation' : 'Unknown',
    claimantName: claimant ? claimant.name : null,
    lineId: line ? line.id : null,
    lineLabel: claimant && line ? `${claimant.name} / ${line.coverage} - ${line.lineNumber}${line.vehicle ? ` - ${line.vehicle}` : ''}` : 'All',
    performer,
    attachmentUrl: doc.file.url || '',
    attachmentName: attachmentName,
    fileNote: {
      category: rule ? rule.category : 'Misc',
      subcategory: 'Documentation',
      claimantLineId: line ? line.id : null,
      access: 'General',
      subject,
      note: subject,
      attachments: doc.file.url ? [{ fileName: `${attachmentName}.pdf`, url: doc.file.url, description: `Pages ${doc.pages} of ${doc.sourceFileName}` }] : [],
      notify: performer ? [performer] : [],
      createdBy: 'Solvrays Indexing',
    },
    handling: doc.handling || fbfsHandlingPriority(doc.docType, doc.barcodes),
    barcodes: doc.barcodes || [],
    check: doc.docType === 'SUBROGATION_CHECK' ? doc.check : null,
    taskUpdate: {
      name: subject,
      priority: rule ? rule.priority : 'Medium',
      ...(rule && rule.slaHours ? { slaHours: rule.slaHours } : {}),
      performer,
      comments: warnings.join('\n'),
      updatedBy: 'Solvrays Indexing',
    },
    reviewSummary: [
      `Document: ${doc.docType} (pages ${doc.pages} of ${doc.sourceFileName})`,
      `Claim number on document: ${doc.claimNumberRaw || 'none'}`,
      `Subject: ${doc.subject.first} ${doc.subject.last}`.trim(),
      `Proposed claim: ${claim ? claim.claimNumber : 'not found'}`,
      `Proposed line: ${claimant && line ? `${claimant.name} / ${line.coverage} - ${line.lineNumber}` : 'unresolved'}`,
      `Proposed file note: ${rule ? rule.category : '-'} / ${subject}`,
      `Handling priority: ${(doc.handling || {}).priority || '-'} (${(doc.handling || {}).label || '-'}, ${(doc.handling || {}).source || '-'})`,
      `Performer: ${performer || '-'}`,
      ...exceptions.map((e) => `EXCEPTION: ${e}`),
      ...warnings.map((w) => `NOTE: ${w}`),
      `Evidence: ${doc.evidence}`,
    ].join('\n'),
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { prepareDocuments, applyIndexingRules, fbfsParseClaimNumber, fbfsNormalizeClaimNumber, fbfsParseDate, fbfsTitleCase, fbfsReceivedDate, fbfsHandlingPriority, FBFS_DOC_RULES, FBFS_BARCODE_PRIORITY };
}
