/* Builds the importable PulseGene flow (ZIP with manifest.json) for the FBFS mailroom indexing demo.
 * The Transform nodes embed fbfs-indexing-rules.js verbatim, so the flow runs the same code as the unit tests.
 * Usage: node pulsegene/build-workflow.js  ->  pulsegene/dist/fbfs-mailroom-indexing.zip */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const dir = __dirname;
const rulesSource = fs
  .readFileSync(path.join(dir, 'fbfs-indexing-rules.js'), 'utf8')
  .replace(/\nif \(typeof module[\s\S]*$/, '\n');
const splittingInstruction = fs.readFileSync(path.join(dir, 'splitting-instruction.md'), 'utf8');

const W = 226;
const H = 246;
const node = (id, type, x, y, title, data) => ({
  id,
  type,
  width: W,
  height: H,
  position: { x, y },
  data: { type, nodeId: id, title, description: '', tags: [], tagsFilter: [], deletable: true, style: { width: 400, height: 500 }, ...data, config: { tags: [], tagsFilter: [], ...(data.config || {}) } },
});
const transform = (id, x, y, title, script) => node(id, 'Transform', x, y, title, { script, language: 'javascript', config: { script, language: 'javascript' } });
const http = (id, x, y, title, method, url, body) => {
  const data = {
    id,
    url,
    method,
    auth: { type: 'none' },
    headers: { 'Content-Type': 'application/json', 'X-FBFS-API-Key': '{{intake.data.apiKey}}' },
    body: body || '',
    formData: {},
    queryParams: {},
    outputAs: '',
    responseType: 'auto',
    useIncomingBody: false,
    cookieConfig: { useCookies: false, storeCookies: false, cookieVariableName: '', cookieSourceVariable: '' },
    errorHandling: { enabled: false, errorRoutes: [], statusCodes: [] },
  };
  return node(id, 'HttpRequest', x, y, title, { ...data, config: { headers: data.headers } });
};
const edge = (source, target, sourceHandle = null, type = 'gradient') => ({
  id: `e-${source}-${target}${sourceHandle ? `-${sourceHandle}` : ''}`,
  source,
  target,
  sourceHandle,
  targetHandle: null,
  type,
  animated: type !== 'dashed',
});

const intakeScript = `// ClouGene folder watch posts { event, data: { file: { url, name, type } } }; a manual run can pass file_url / file_name.
const v = context.variables || {};
const file = (v.data && v.data.file) || {};
const fileUrl = file.url || v.file_url || '';
const fileName = file.name || v.file_name || decodeURIComponent(String(fileUrl).split('?')[0].split('/').pop() || 'scan.pdf');
if (!fileUrl) throw new Error('No scanned file: expected data.file.url (ClouGene folder watch) or file_url');
if (file.type && file.type !== 'application/pdf') throw new Error('Mailroom indexing only handles PDF scans, got ' + file.type);
return {
  fileUrl,
  fileName,
  receivedAt: v.timestamp || new Date().toISOString(),
  claimsUrl: String(v.FBFS_CLAIMS_URL || 'https://svg-fbfs-claims-simulation.onrender.com').replace(/\\/$/, ''),
  apiKey: v.FBFS_API_KEY || 'test-fbfs-api-key-12345',
  // URL the BrowGene browser can open (may differ from the API URL the worker uses).
  claimsUiUrl: String(v.FBFS_CLAIMS_UI_URL || v.FBFS_CLAIMS_URL || 'https://svg-fbfs-claims-simulation.onrender.com').replace(/\\/$/, ''),
  // ScribeGene for the archive renditions (PDF/A-3b package + redacted copy); inline = no ClouGene upload (testing).
  barcodeRequest: { file_url: fileUrl },
  scribeGeneUrl: String(v.FBFS_SCRIBEGENE_URL || 'http://svg-scribegene:8000').replace(/\\/$/, ''),
  archiveInline: String(v.FBFS_ARCHIVE_INLINE || '').toLowerCase() === 'true',
  // Document types entered through the claims screen by BrowGene instead of the API ("none" = API only).
  screenEntryDocTypes: String(v.FBFS_SCREEN_ENTRY || 'VEHICLE_TITLE').split(',').map((x) => x.trim().toUpperCase()).filter(Boolean),
};`;

const browTask = `Open {{intake.data.claimsUiUrl}}/claim.html?claim={{rules.data.claimNumber}}
You are a mailroom indexer working in the Farm Bureau Claims system. Stay on this page; do not open any other URL.

1. In "Page Actions" on the left, click "New File Note".
2. In the "New File Note" dialog fill in:
   - Category: select "{{rules.data.fileNote.category}}"
   - Subcategory: select "Documentation"
   - Claimant / Line: select the option that contains "{{rules.data.lineLabel}}"
   - Access: select "General"
   - Subject: type exactly: {{rules.data.fileNote.subject}}
   - Note: type exactly: {{attachArchive.data.fileNote.note}}
   - Attach from document link: paste {{attachArchive.data.attachmentUrl}}
   - File name (next to it): type {{rules.data.attachmentName}}
   - Click "Add link" and check that the file appears in the File Name table.
   - Notify Performers: select "{{rules.data.performer}}"
3. Click "Save".
4. Confirm a file note with the subject above is listed under "File Notes" and a "Review File Note" task is listed under "Tasks".

Use the values exactly as given. Return JSON: {"saved": true|false, "subject": "<subject shown>", "claimantLine": "<line shown>", "task": "<task performer>"}`;

const prepareScript = `${rulesSource}
// PulseGene stores a Transform result as { data: <result>, endpoint }; HTTP/ScribeGene results are stored as-is.
const nodeData = (id) => {
  const v = context.nodeResults && context.nodeResults[id];
  return v && v.data && typeof v.data === 'object' && !Array.isArray(v.data) && Object.keys(v).every((k) => k === 'data' || k === 'endpoint') ? v.data : v;
};
const candidates = [context.nodeResults?.fbfsSplit, context.variables?.fbfsSplit, context.nodeResults?.fbfsSplit?.data, context.nodeResults?.fbfsSplit_raw];
const split = candidates.find((x) => x && (Array.isArray(x.split_results) || Array.isArray(x.split_files)));
if (!split) throw new Error('ScribeGene split result not found');
if (split.fallback || split.error) throw new Error('ScribeGene could not split the scan: ' + (split.error || split.summary));
// Barcodes on the scan (mailroom cover/label barcodes) set the FBFS handling priority; HTTP results are stored raw.
const barcodes = (context.nodeResults && context.nodeResults.readBarcodes) || { barcodes: [] };
const out = prepareDocuments(split, nodeData('intake') || {}, barcodes);
if (!out.documents.length) throw new Error('ScribeGene returned no documents for ' + out.sourceFileName);
return out;`;

const rulesScript = `${rulesSource}
// PulseGene stores a Transform result as { data: <result>, endpoint }; HTTP/ScribeGene results are stored as-is.
const nodeData = (id) => {
  const v = context.nodeResults && context.nodeResults[id];
  return v && v.data && typeof v.data === 'object' && !Array.isArray(v.data) && Object.keys(v).every((k) => k === 'data' || k === 'endpoint') ? v.data : v;
};
const result = applyIndexingRules(LOOP_ITEM, nodeData('claimLookup') || {});
// Loop iteration outputs persist, so keep a running log of every document for the run summary.
const previous = (loopCurrentIndex > 0 && (nodeData('rules') || {}).processed) || [];
result.processed = previous.concat([{ pages: result.pages, docType: result.docType, decision: result.decision, claimNumber: result.claimNumber, line: result.lineLabel, subject: result.fileNote.subject, performer: result.performer, handlingPriority: result.handling ? result.handling.priority : null, slaHours: result.taskUpdate.slaHours || null, exceptions: result.exceptions, warnings: result.warnings }]);
return result;`;

const nodeDataHelper = `// PulseGene stores a Transform result as { data: <result>, endpoint }; HTTP/ScribeGene results are stored as-is.
const nodeData = (id) => {
  const v = context.nodeResults && context.nodeResults[id];
  return v && v.data && typeof v.data === 'object' && !Array.isArray(v.data) && Object.keys(v).every((k) => k === 'data' || k === 'endpoint') ? v.data : v;
};
`;

const archiveRequestScript = `${nodeDataHelper}const intake = nodeData('intake') || {};
const r = nodeData('rules') || {};
const doc = LOOP_ITEM;
const name = [doc.subject && doc.subject.first, doc.subject && doc.subject.last].filter(Boolean).join(' ');
return {
  file_url: doc.file.url,
  title: r.fileNote.subject,
  doc_type: r.docType,
  fields: { claimNumber: r.claimNumber, claimant: r.claimantName, line: r.lineLabel, documentType: r.docType,
    category: r.fileNote.category, provider: doc.providerName || null, dateOfService: doc.dateOfService || null,
    receivedDate: doc.receivedDate, sourceFile: doc.sourceFileName, pages: doc.pages },
  pii_terms: [...new Set([name, r.claimantName].filter(Boolean))],
  outputs: ['package', 'redacted'],
  folder_path: 'fbfs-mailroom/archive/' + r.claimNumber,
  inline: !!intake.archiveInline,
};`;

const fileNetRequestScript = `${nodeDataHelper}const r = nodeData('rules') || {};
const a = (context.nodeResults && context.nodeResults.archiveDoc) || {};
if (!a.package || !a.redacted) throw new Error('ScribeGene archive did not return the package and redacted renditions');
const url = (part) => part.file_url || ('data:application/pdf;base64,' + part.content_base64);
const prop = (identifier, value) => ({ identifier, value: value == null ? null : String(value) });
const common = [prop('ClaimNumber', r.claimNumber), prop('DocumentType', r.docType), prop('Claimant', r.claimantName),
  prop('Line', r.lineLabel), prop('ReceivedDate', LOOP_ITEM.receivedDate), prop('SourceFile', LOOP_ITEM.sourceFileName + ' p' + r.pages)];
const element = (part, name) => ({ type: 'CONTENT_TRANSFER', contentType: 'application/pdf', retrievalName: name, subContentTransfer: { contentUrl: url(part) } });
const query = \`mutation FileIndexedDocument($folder: String!, $pkgName: String!, $pkgProps: [PropertyIdentifierAndScalarValue!], $pkgContent: [ContentElementInput!]!,
  $redName: String!, $redProps: [PropertyIdentifierAndScalarValue!], $redContent: [ContentElementInput!]!) {
  pkg: createDocument(repositoryIdentifier: "FBFSOS", fileInFolderIdentifier: $folder, classIdentifier: "ClaimDocument",
    documentProperties: { name: $pkgName, properties: $pkgProps, contentElements: { replace: $pkgContent } }, checkinAction: {}) { id name folderPath }
  red: createDocument(repositoryIdentifier: "FBFSOS", fileInFolderIdentifier: $folder, classIdentifier: "RedactedRendition",
    documentProperties: { name: $redName, properties: $redProps, contentElements: { replace: $redContent } }, checkinAction: {}) { id name }
}\`;
return {
  query,
  variables: {
    folder: '/Claims/' + r.claimNumber,
    pkgName: r.fileNote.subject,
    pkgProps: common.concat([prop('ArchiveConformance', a.package.conformance), prop('EmbeddedParts', Object.keys(a.package.parts || {}).join(', '))]),
    pkgContent: [element(a.package, r.attachmentName + '.pdf')],
    redName: r.fileNote.subject + ' (redacted)',
    redProps: common.concat([prop('ArchiveConformance', a.redacted.conformance), prop('RedactionCount', a.redacted.redaction_count),
      prop('RedactionVerified', a.redacted.verified)]),
    redContent: [element(a.redacted, r.attachmentName + ' (redacted).pdf')],
  },
};`;

const attachArchiveScript = `${nodeDataHelper}const r = nodeData('rules') || {};
const a = nodeData('archiveDoc') || {};
// HTTP results are stored as-is: read the GraphQL response raw ({ data, errors }) - nodeData() would unwrap its data.
const fn = (context.nodeResults && context.nodeResults.filenetCommit) || {};
if (fn.errors && fn.errors.length) throw new Error('FileNet: ' + fn.errors.map((e) => e.message).join('; '));
const pkg = fn.data && fn.data.pkg, red = fn.data && fn.data.red;
if (!pkg || !red) throw new Error('FileNet did not return the created documents');
const archiveUrl = a.package.file_url || null;
const note = r.fileNote.subject + '\\n\\nFiled in FileNet (FBFSOS ' + pkg.folderPath + ') as ' + pkg.id +
  ': PDF/A-3b archive with document.md, document.jsonld and tables.parquet. Redacted copy ' + red.id +
  ' (' + a.redacted.redaction_count + ' PII redactions, verified: ' + a.redacted.verified + ').';
const attachment = archiveUrl
  ? { fileName: r.attachmentName + '.pdf', url: archiveUrl, description: 'PDF/A-3b archive (FileNet ' + pkg.id + ')' }
  : { fileName: r.attachmentName + '.pdf', contentBase64: a.package.content_base64, description: 'PDF/A-3b archive (FileNet ' + pkg.id + ')' };
return {
  fileNote: Object.assign({}, r.fileNote, { note, attachments: [attachment] }),
  attachmentUrl: archiveUrl || r.attachmentUrl,
  filenetId: pkg.id,
  redactedFilenetId: red.id,
};`;

const summaryScript = `// PulseGene stores a Transform result as { data: <result>, endpoint }; HTTP/ScribeGene results are stored as-is.
const nodeData = (id) => {
  const v = context.nodeResults && context.nodeResults[id];
  return v && v.data && typeof v.data === 'object' && !Array.isArray(v.data) && Object.keys(v).every((k) => k === 'data' || k === 'endpoint') ? v.data : v;
};
const processed = (nodeData('rules') || {}).processed || [];
return {
  sourceFile: (nodeData('intake') || {}).fileName,
  documents: processed.length,
  autoIndexed: processed.filter((p) => p.decision === 'AUTO').length,
  sentToReview: processed.filter((p) => p.decision !== 'AUTO').length,
  results: processed,
};`;

const nodes = [
  node('settings', 'ConvoTrigger', 0, 300, 'Workflow Settings', {
    isListening: true,
    triggerConfig: {
      prompt: '@fbfs_mailroom_indexing',
      triggerType: 'conversation',
      sendWebhookAcknowledgement: true,
      testPayload: { event: 'file.created', data: { file: { name: 'SCAN-20261120-BATCH.pdf', type: 'application/pdf', url: 'https://<clougene>/api/files/<id>/download' } } },
    },
  }),
  transform('intake', 350, 300, 'Mailroom Intake', intakeScript),
  http('readBarcodes', 450, 300, 'Read Barcodes (handling priority)', 'POST', '{{intake.data.scribeGeneUrl}}/api/media/barcodes', '{{intake.data.barcodeRequest}}'),
  node('fbfsSplit', 'ScribeGene', 700, 300, 'Split & Classify Scan', {
    operation: 'split_pdf',
    model: '',
    file_path: '{{intake.data.fileUrl}}',
    current_file_name: '{{intake.data.fileName}}',
    splitting_instruction: splittingInstruction,
    split_by_doctype: true,
    create_files: true,
    upload_destination: 'clougene',
    folder_path: 'fbfs-mailroom/indexed',
    outputAs: 'fbfsSplit',
    unlock_pdf: true,
    system_prompt: '',
    config: { operation: 'split_pdf' },
  }),
  transform('prepare', 1050, 300, 'Pair Splits + Extracted Fields', prepareScript),
  node('docLoop', 'Loop', 1400, 300, 'For Each Document', {
    config: { loopType: 'array', arrayPath: 'prepare.data.documents', count: 50, executionMode: 'sequential', collectFilterType: '', collectFromNodeId: '', collectOutputPath: '' },
  }),
  http('claimLookup', 1750, 600, 'Claims System Lookup', 'GET', '{{intake.data.claimsUrl}}/api/v1/claims/lookup?{{LOOP_ITEM.lookupQuery}}'),
  transform('rules', 2100, 600, 'FBFS Indexing Rules', rulesScript),
  node('needsReview', 'If', 2450, 600, 'Needs Human Review?', { condition: "(function () { try { var r = nodeResults.rules; r = r && r.data && r.data.decision ? r.data : r; return !r || r.decision !== 'AUTO'; } catch (e) { return true; } })()" }),
  transform('archiveRequest', 2800, 800, 'Archive Request', archiveRequestScript),
  http('archiveDoc', 3150, 800, 'ScribeGene: PDF/A-3b + Redacted Copy', 'POST', '{{intake.data.scribeGeneUrl}}/api/archive/process', '{{archiveRequest.data}}'),
  transform('filenetRequest', 3500, 800, 'FileNet createDocument Request', fileNetRequestScript),
  http('filenetCommit', 3850, 800, 'FileNet P8: File Documents', 'POST', '{{intake.data.claimsUrl}}/content-services/graphql', '{{filenetRequest.data}}'),
  transform('attachArchive', 4200, 800, 'Link Archive to File Note', attachArchiveScript),
  node('screenEntry', 'If', 4550, 800, 'Enter via Claims Screen?', {
    condition: '(function () { try { var i = nodeResults.intake, r = nodeResults.rules; i = i && i.data && i.data.screenEntryDocTypes ? i.data : i; r = r && r.data && r.data.docType ? r.data : r; return (i.screenEntryDocTypes || []).indexOf(r.docType) >= 0; } catch (e) { return false; } })()',
  }),
  node('browgeneFileNote', 'BrowGene', 4900, 650, 'BrowGene: File Note on Screen', {
    agent_type: 'org',
    execution_mode: 'agentic',
    llm_provider: 'google',
    llm_model_name: '',
    use_cloud_api: true,
    extract_as_json: true,
    output_schema: '{"saved": true, "subject": "", "claimantLine": "", "task": ""}',
    agentTaskDescription: browTask,
    enable_recording: true,
    enable_snapshots: true,
    snapshot_mode: 'random',
    snapshot_count: 3,
    snapshot_at_steps: [],
    snapshot_interval_seconds: 30,
    enable_screenshot_pdf: false,
    screenshot_pdf_save_to_clougene: false,
    screenshot_pdf_clougene_folder: '',
    script_config: { url: '', actions: [], timeout: 30000, outputAs: 'webScriptResult', variables: {} },
  }),
  http('postFileNote', 4900, 950, 'Create File Note', 'POST', '{{intake.data.claimsUrl}}/api/v1/claims/{{rules.data.claimNumber}}/file-notes', '{{attachArchive.data.fileNote}}'),
  http('updateActivity', 5250, 950, 'Update Review Activity', 'PATCH', '{{intake.data.claimsUrl}}/api/v1/tasks/{{postFileNote.task.id}}', '{{rules.data.taskUpdate}}'),
  node('exceptionQueue', 'RouteGene', 2800, 400, 'Mailroom Exception Queue', {
    useAdditionalFileSources: true,
    useClouGeneFiles: false,
    useExternalFiles: false,
    config: {
      boardId: '',
      statusConfigId: '',
      typeConfigId: 'default',
      status: 'OPEN',
      title: 'Indexing review: {{rules.data.docType}} - {{LOOP_ITEM.subject.first}} {{LOOP_ITEM.subject.last}} ({{intake.data.fileName}} p{{rules.data.pages}})',
      description: '{{rules.data.reviewSummary}}',
      initialNote: 'Proposed file note: {{rules.data.fileNote.category}} / {{rules.data.fileNote.subject}}',
      initialComment: '',
      useAdditionalFileSources: true,
      additionalFileSources: [
        { id: 'scan-split', name: 'Split document', enabled: true, variableName: '{{LOOP_ITEM.file}}', fieldMapping: { id: 'id', url: 'url', name: 'name' } },
      ],
    },
  }),
  transform('runSummary', 1750, 100, 'Run Summary', summaryScript),
  node('webhookResponse', 'WebhookResponse', 2100, 100, 'Return Summary', {
    statusCode: 200,
    responseFormat: 'json',
    useIncomingData: false,
    variablePath: '',
    staticResponse: '{{runSummary.data}}',
    headers: {},
    filename: '',
  }),
];

const edges = [
  edge('settings', 'intake'),
  edge('intake', 'readBarcodes'),
  edge('readBarcodes', 'fbfsSplit'),
  edge('fbfsSplit', 'prepare'),
  edge('prepare', 'docLoop'),
  edge('docLoop', 'claimLookup', 'loop-body', 'dashed'),
  edge('claimLookup', 'rules'),
  edge('rules', 'needsReview'),
  edge('needsReview', 'exceptionQueue', 'true', 'conditional'),
  edge('needsReview', 'archiveRequest', 'false', 'conditional'),
  edge('archiveRequest', 'archiveDoc'),
  edge('archiveDoc', 'filenetRequest'),
  edge('filenetRequest', 'filenetCommit'),
  edge('filenetCommit', 'attachArchive'),
  edge('attachArchive', 'screenEntry'),
  edge('screenEntry', 'browgeneFileNote', 'true', 'conditional'),
  edge('screenEntry', 'postFileNote', 'false', 'conditional'),
  edge('postFileNote', 'updateActivity'),
  edge('docLoop', 'runSummary'),
  edge('runSummary', 'webhookResponse'),
];

const workflow = {
  name: 'FBFS Mailroom Indexing',
  description: 'ClouGene scan folder -> ScribeGene split/classify/extract -> FBFS indexing rules -> File Note + Review activity in the claims system, exceptions to RouteGene.',
  workflowType: 'pulsegene',
  nodes,
  edges,
};

const out = path.join(dir, 'dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'fbfs-mailroom-indexing.json'), JSON.stringify(workflow, null, 2));
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify({ exportedAt: new Date().toISOString(), exportedBy: 'svg-fbfs-claims-simulation', workflowCount: 1 }, null, 2));
execFileSync('zip', ['-j', '-q', path.join(out, 'fbfs-mailroom-indexing.zip'), path.join(out, 'manifest.json'), path.join(out, 'fbfs-mailroom-indexing.json')]);
console.log(`Wrote ${path.join(out, 'fbfs-mailroom-indexing.zip')} (${nodes.length} nodes, ${edges.length} edges)`);
