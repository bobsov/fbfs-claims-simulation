import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claims } from '../src/seed-data';
import type { Claim } from '../src/types';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const rules = require('./fbfs-indexing-rules.js');

const lookup = (claimNumber: string | null, last?: string, first?: string): { matchedBy: string; claims: Claim[] } => {
  const n = claimNumber ? rules.fbfsNormalizeClaimNumber(claimNumber) : null;
  const byNumber = n ? claims.find((c) => c.claimNumber.startsWith(n.slice(0, 8))) : undefined;
  if (byNumber) return { matchedBy: 'claimNumber', claims: [byNumber] };
  const hits = claims.filter((c) => c.claimants.some((p) => p.name.endsWith(` ${String(last).toUpperCase()}`) && (!first || p.name.startsWith(String(first).toUpperCase()))));
  return { matchedBy: hits.length ? 'name' : 'none', claims: hits };
};

const split = (fileName: string, items: Record<string, unknown>[]) =>
  rules.prepareDocuments(
    {
      split_results: items,
      split_files: items.map((p, i) => ({ start_page: p.start_page, end_page: p.end_page, file_url: `https://clougene.test/split-${i}.pdf`, filename: `split-${i}.pdf` })),
      total_pages: Math.max(...items.map((p) => Number(p.end_page))),
    },
    { fileName },
  );

const index = (doc: { claimNumber: string | null; subject: { last: string; first: string } }) =>
  rules.applyIndexingRules(doc, lookup(doc.claimNumber, doc.subject.last, doc.subject.first));

test('claim number parsing and OCR fixes', () => {
  assert.deepEqual(rules.fbfsParseClaimNumber('A520566P01'), { normalized: 'A520566P01', base: 'A520566', lob: 'P', lobName: 'Personal Lines', lineDigits: '01', claimLevel: false });
  assert.equal(rules.fbfsNormalizeClaimNumber('A68417 4C0O'), 'A684174C00');
  assert.equal(rules.fbfsParseClaimNumber(null), null);
  assert.equal(rules.fbfsTitleCase('COUNTY OF ELLIS'), 'County of Ellis');
});

test('Example 1: signed domestic return receipt (C00 -> name match, stamp date)', () => {
  const { documents } = split('SCAN-20261120-0001.pdf', [
    { doc_type: 'SIGNED_DOMESTIC_RETURN_RECEIPT', start_page: 1, end_page: 1, claim_number: 'A684174C00', subject_last_name: 'BISKING', subject_first_name: 'NATSUYO', signature_present: true, delivery_date: 'NOV 17 2026', confidence: 0.95 },
  ]);
  const r = index(documents[0]);
  assert.equal(r.decision, 'AUTO');
  assert.equal(r.claimNumber, 'A684174C00');
  assert.equal(r.lineLabel, 'NATSUYO BISKING / Collision - (170) - 04 - 2017 FORD ESCAPE SE 4634');
  assert.equal(r.fileNote.category, 'Misc');
  assert.equal(r.fileNote.subject, 'Signed Domestic Return Receipt Received 11/17/2026');
  assert.equal(r.fileNote.attachments[0].fileName, 'SDRR.pdf');
  assert.equal(r.performer, 'Terry Burkle');
  assert.equal(r.taskUpdate.priority, 'Medium');
});

test('Example 1b: unsigned receipt', () => {
  const { documents } = split('SCAN-20261120-0001.pdf', [
    { doc_type: 'SIGNED_DOMESTIC_RETURN_RECEIPT', start_page: 1, end_page: 1, claim_number: 'A684174C00', subject_last_name: 'BISKING', subject_first_name: 'NATSUYO', signature_present: false, delivery_date: '11/17/2026', confidence: 0.95 },
  ]);
  assert.equal(index(documents[0]).fileNote.subject, 'Unsigned Domestic Return Receipt Received 11/17/2026');
});

test('Example 2: title (P01 -> line 01 Collision, claim owner)', () => {
  const { documents } = split('SCAN-20261120-0002.pdf', [
    { doc_type: 'VEHICLE_TITLE', start_page: 1, end_page: 3, claim_number: 'A520566P01', subject_last_name: 'Brogna', subject_first_name: 'Sherra', vehicle_year: '2012', vehicle_make: 'DODGE', vehicle_model: 'Durango', confidence: 0.92 },
  ]);
  const r = index(documents[0]);
  assert.equal(r.decision, 'AUTO');
  assert.equal(r.lineLabel, 'SHERRA BROGNA / Collision - 01 - 2012 Dodge DURANGO 8363');
  assert.equal(r.fileNote.category, 'Title');
  assert.equal(r.fileNote.subject, 'Title for 2012 Dodge Durango');
  assert.equal(r.fileNote.attachments[0].fileName, '2012 Dodge Durango - Title.pdf');
  assert.equal(r.performer, 'Jenny Miner');
});

test('Example 2b: title without the mailing page -> name search, Collision line chosen', () => {
  const { documents } = split('SCAN-20261120-0006.pdf', [
    { doc_type: 'VEHICLE_TITLE', start_page: 1, end_page: 2, claim_number: null, subject_last_name: 'BROGNA', subject_first_name: 'SHERRA', vehicle_year: '2012', vehicle_make: 'DODGE', vehicle_model: 'Durango', confidence: 0.9 },
  ]);
  const r = index(documents[0]);
  assert.equal(r.decision, 'AUTO');
  assert.equal(r.claimNumber, 'A520566P00');
  assert.equal(r.lineId, 'A520566P00-L01');
  assert.ok(r.warnings.some((w: string) => w.includes('found by name search')));
});

test('Example 3: WC bill keeps its report, High priority, claim owner', () => {
  const { documents } = split('SCAN-20261120-0003.pdf', [
    { doc_type: 'MEDICAL_BILL', start_page: 1, end_page: 3, claim_number: 'A868838W00', subject_last_name: 'Coren', subject_first_name: 'Vinata', provider_name: 'ALLINA HEALTH SYSTEM', date_of_service: '07/21/2026', is_workers_comp: true, confidence: 0.93 },
  ]);
  const r = index(documents[0]);
  assert.equal(r.decision, 'AUTO');
  assert.equal(r.lineLabel, 'VINATA COREN / Work Comp - Medical - (WC) - 01');
  assert.equal(r.fileNote.subject, 'Med Bill-Allina Health System-7.21.26');
  assert.equal(r.fileNote.attachments[0].fileName, 'Med Bill-Allina Health System-7.21.26.pdf');
  assert.equal(r.taskUpdate.priority, 'High');
  assert.equal(r.performer, 'Work Group-Exception Queue-Work Comp');
});

test('Example 4: PIP bill + EMS report split into two notes; report inherits provider/date', () => {
  const { documents } = split('SCAN-20261120-0004.pdf', [
    { doc_type: 'MEDICAL_BILL', start_page: 1, end_page: 1, claim_number: 'A513004P04', subject_last_name: 'Buckley', subject_first_name: 'Neelofar', provider_name: 'COUNTY OF ELLIS', date_of_service: '06/06/2026', confidence: 0.94 },
    { doc_type: 'MEDICAL_REPORT', start_page: 2, end_page: 4, claim_number: null, subject_last_name: 'Buckley', subject_first_name: 'Neelofar', provider_name: 'ELLIS COUNTY EMS', date_of_service: '06/06/2026', confidence: 0.9 },
  ]);
  const [bill, report] = documents.map(index);
  assert.equal(bill.decision, 'AUTO');
  assert.equal(bill.fileNote.category, 'Med Bill');
  assert.equal(bill.fileNote.subject, 'Med Bill-County of Ellis-6.6.26');
  assert.equal(bill.taskUpdate.priority, 'High');
  assert.equal(bill.performer, 'Nicole Howard');
  assert.equal(bill.lineId, 'A513004P00-L04');
  assert.equal(report.decision, 'AUTO');
  assert.equal(report.fileNote.category, 'Med Report/Rcd');
  assert.equal(report.fileNote.subject, 'Med Rpt-County of Ellis-6.6.26');
  assert.equal(report.taskUpdate.priority, 'Medium');
  assert.equal(report.lineId, 'A513004P00-L04');
});

test('Example 5: PIP application (P07 Anoop) and Med Auth (P04 Pola, closed line warning)', () => {
  const { documents } = split('SCAN-20261120-0005.pdf', [
    { doc_type: 'PIP_BENEFITS_APPLICATION', start_page: 1, end_page: 1, claim_number: 'A512364P07', subject_last_name: 'Bonus', subject_first_name: 'Anoop', confidence: 0.93 },
    { doc_type: 'MEDICAL_AUTHORIZATION', start_page: 2, end_page: 3, claim_number: 'A512364P04', subject_last_name: 'Bonus', subject_first_name: 'Pola', confidence: 0.93 },
  ]);
  const [pip, auth] = documents.map(index);
  assert.equal(pip.decision, 'AUTO');
  assert.equal(pip.lineLabel, 'ANOOP BONUS / Personal Injury Protection - (Per Person) - 07 - 2013 Dodge GRAND CARAVAN 5703');
  assert.equal(pip.fileNote.category, 'PIP Benefits Application');
  assert.equal(pip.fileNote.subject, 'Completed PIP Application Received 11/20/2026');
  assert.equal(pip.performer, 'Mike Kiser');
  assert.equal(auth.decision, 'AUTO');
  assert.equal(auth.lineId, 'A512364P00-L04');
  assert.equal(auth.fileNote.category, 'Medical Authorization');
  assert.equal(auth.fileNote.subject, 'Completed Med Auth Form Received 11/20/2026');
  assert.ok(auth.warnings.some((w: string) => w.includes('Closed')));
});

test('Exceptions: name/line mismatch, unknown claim, unknown document type', () => {
  const { documents } = split('SCAN-20261120-0007.pdf', [
    { doc_type: 'MEDICAL_AUTHORIZATION', start_page: 1, end_page: 1, claim_number: 'A512364P07', subject_last_name: 'Bonus', subject_first_name: 'Pola', confidence: 0.9 },
    { doc_type: 'CORRESPONDENCE', start_page: 2, end_page: 2, claim_number: null, subject_last_name: 'Whitcomb', subject_first_name: 'Darnell', confidence: 0.9 },
    { doc_type: 'MEDICAL_BILL', start_page: 3, end_page: 3, claim_number: 'A999999P01', subject_last_name: 'Nobody', subject_first_name: 'Known', provider_name: 'X', date_of_service: '1/1/2026', confidence: 0.9 },
  ]);
  const [mismatch, letter, unknown] = documents.map(index);
  assert.equal(mismatch.decision, 'REVIEW');
  assert.ok(mismatch.exceptions[0].includes('belongs to ANOOP BONUS'));
  assert.equal(letter.decision, 'REVIEW');
  assert.equal(unknown.decision, 'REVIEW');
  assert.ok(unknown.exceptions.some((e: string) => e.includes('not found')));
});

test('Subrogation check: expedited first, subrogation work group, 3-hour SLA, barcode priority', () => {
  const items = [
    { doc_type: 'SIGNED_DOMESTIC_RETURN_RECEIPT', start_page: 1, end_page: 1, claim_number: 'A684174C00', subject_last_name: 'Bisking', subject_first_name: 'Natsuyo', signature_present: true, delivery_date: 'NOV 17 2026', confidence: 0.92 },
    { doc_type: 'SUBROGATION_CHECK', start_page: 2, end_page: 2, claim_number: 'A684174C00', subject_last_name: 'Bisking', subject_first_name: 'Natsuyo', check_payer: 'GRANITE STATE MUTUAL INSURANCE', check_payee: 'Farm Bureau Property & Casualty Insurance Company', check_amount: 4812.37, check_number: '0048213', check_date: '11/14/2026', confidence: 0.95 },
  ];
  const { documents } = rules.prepareDocuments(
    { split_results: items, split_files: items.map((p, i) => ({ start_page: p.start_page, end_page: p.end_page, file_url: `https://clougene.test/s${i}.pdf` })) },
    { fileName: 'SCAN-20261120-0008.pdf' },
    { barcodes: [{ page: 2, format: 'Code128', text: 'CHK-20261120-0008' }] },
  );
  assert.equal(documents[0].docType, 'SUBROGATION_CHECK', 'checks are processed first');
  assert.deepEqual(documents[0].handling, { priority: 1, label: 'Annuity & Checks', source: 'barcode CHK-20261120-0008' });
  assert.equal(documents[1].handling.priority, 5);
  const r = index(documents[0]);
  assert.equal(r.decision, 'AUTO');
  assert.equal(r.fileNote.category, 'Subrogation');
  assert.equal(r.fileNote.subject, 'Subro Check Received-Granite State Mutual Insurance-$4,812.37-#0048213');
  assert.equal(r.performer, 'Work Group-Subrogation');
  assert.equal(r.taskUpdate.priority, 'High');
  assert.equal(r.taskUpdate.slaHours, 3);
  assert.equal(r.check.amount, 4812.37);
});

test('Handling priority without a barcode comes from the document type; unreadable check goes to review', () => {
  assert.equal(rules.fbfsHandlingPriority('SUBROGATION_CHECK', []).priority, 1);
  assert.equal(rules.fbfsHandlingPriority('MEDICAL_BILL', [{ text: 'LAPP-99' }]).label, 'Life Applications');
  const { documents } = split('SCAN-x.pdf', [{ doc_type: 'SUBROGATION_CHECK', start_page: 1, end_page: 1, claim_number: 'A684174C00', subject_last_name: 'Bisking', check_payer: null, check_amount: null, confidence: 0.9 }]);
  const r = index(documents[0]);
  assert.equal(r.decision, 'REVIEW');
  assert.ok(r.exceptions.includes('Check payer or amount could not be read'));
});
