/* Dry-runs dist/fbfs-mailroom-indexing.json without PulseGene: executes the flow's Transform scripts with the same
 * sandbox wrapper as svg-solvrays transform.ts, evaluates the If condition, resolves {{...}} templates and sends the
 * HTTP requests to the claims simulation. The ScribeGene step is replayed from pulsegene/out/<scan>.split.json.
 * Results are stored like svg-solvrays workflow-engine.ts: a Transform result is { data: <result>, endpoint } in
 * context[id], variables[id] and nodeResults[id] (fields also spread into variables); HTTP/ScribeGene results as-is.
 * Templates resolve like utils.ts resolveContextPath (one ".data" unwrap); Loop arrayPath = lodash.get(variables).
 * Usage: node pulsegene/dry-run.js SCAN-20261120-0004.pdf [http://localhost:8099] */
const fs = require('fs');
const path = require('path');

const scan = process.argv[2] || 'SCAN-20261120-BATCH.pdf';
const claimsUrl = process.argv[3] || 'http://localhost:8099';
const flow = JSON.parse(fs.readFileSync(path.join(__dirname, 'dist', 'fbfs-mailroom-indexing.json'), 'utf8'));
const byId = Object.fromEntries(flow.nodes.map((n) => [n.id, n]));
const context = { variables: { data: { file: { name: scan, type: 'application/pdf', url: `${claimsUrl}/demo/${scan}` } }, FBFS_CLAIMS_URL: claimsUrl, FBFS_SCREEN_ENTRY: process.env.FBFS_SCREEN_ENTRY || 'none', FBFS_SCRIBEGENE_URL: process.env.FBFS_SCRIBEGENE_URL || 'http://localhost:8077', FBFS_ARCHIVE_INLINE: 'true' }, nodeResults: {} };

const nodeCtx = {};
const walk = (obj, parts) => parts.reduce((o, k) => (o == null ? undefined : o[k]), obj);
const resolvePath = (expr) => {
  const parts = expr.split('.');
  if (parts[0] === 'LOOP_ITEM') return walk(context.variables.LOOP_ITEM, parts.slice(1));
  if (parts[0] === 'variables') return walk(context.variables, parts.slice(1));
  if (parts[0] in nodeCtx) {
    let cur = nodeCtx[parts[0]];
    let rest = parts.slice(1);
    if (rest[0] === 'data' && cur && cur.data) {
      cur = cur.data;
      rest = rest.slice(1);
    }
    return walk(cur, rest);
  }
  return walk(context.variables, parts);
};
const interpolate = (tpl) => {
  const whole = /^\{\{(.+?)\}\}$/.exec(String(tpl).trim());
  if (whole && !whole[1].includes('{{')) {
    const v = resolvePath(whole[1].trim());
    if (v !== undefined && v !== null) return v;
  }
  return String(tpl).replace(/\{\{(.*?)\}\}/g, (_, e) => {
    const v = resolvePath(e.trim());
    return v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
  });
};
const store = (id, data) => {
  nodeCtx[id] = data;
  context.nodeResults[id] = data;
  context.variables[id] = data;
  if (byId[id] && byId[id].data.outputAs) context.variables[byId[id].data.outputAs] = data;
};
const storeTransform = (id, result) => {
  if (result && typeof result === 'object' && !Array.isArray(result)) Object.assign(context.variables, result);
  store(id, { data: result, endpoint: result && result.endpoint });
};

async function runTransform(id) {
  const script = byId[id].data.script;
  const keys = Object.keys(context.variables).filter((k) => !['LOOP_ITEM', 'loopCurrentItem', 'loopCurrentIndex', 'loopTotalItems', 'input', 'context'].includes(k) && /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k));
  const wrapped = `const input = arguments[0]; const context = arguments[1];
    const LOOP_ITEM = context.variables?.LOOP_ITEM; const loopCurrentItem = context.variables?.loopCurrentItem;
    const loopCurrentIndex = context.variables?.loopCurrentIndex; const loopTotalItems = context.variables?.loopTotalItems;
    ${keys.map((k) => `const ${k} = context.variables['${k}'];`).join('\n')}
    return (async () => { try { ${script} } catch (error) { throw new Error('Transform script error: ' + error.message); } })();`;
  storeTransform(id, await new Function(wrapped)({}, context));
}

async function runHttp(id) {
  const d = byId[id].data;
  const url = interpolate(d.url);
  if (/\{\{/.test(url)) throw new Error(`${id}: unresolved template in URL ${url}`);
  const headers = Object.fromEntries(Object.entries(d.headers).map(([k, v]) => [k, interpolate(v)]));
  const body = d.body ? interpolate(d.body) : undefined;
  const res = await fetch(url, { method: d.method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(`${id} ${d.method} ${url} -> ${res.status} ${JSON.stringify(json)}`);
  store(id, json);
}

const evalIf = (id) => {
  const proxied = Object.fromEntries(Object.entries(context.nodeResults).map(([k, v]) => [k, v && typeof v === 'object' && !('output' in v) ? new Proxy(v, { get: (t, p, r) => (p === 'output' ? t : Reflect.get(t, p, r)) }) : v]));
  const fn = new Function('nodeResults', `return (${byId[id].data.condition});`);
  const out = fn(proxied);
  if (out && typeof out === 'object') throw new Error(`${id}: condition returned an object (safeEval error)`);
  return !!out;
};

(async () => {
  await runTransform('intake');
  const split = JSON.parse(fs.readFileSync(path.join(__dirname, 'out', scan.replace('.pdf', '.split.json')), 'utf8'));
  // Shape of the PulseGene ScribeGene split_pdf result (split_results + split_files with ClouGene URLs).
  await runHttp('readBarcodes');
  store('fbfsSplit', {
    ...split,
    split_results: split.split_plan,
    split_files: split.split_plan.map((p, i) => ({ doc_type: p.doc_type, start_page: p.start_page, end_page: p.end_page, filename: `${p.doc_type}_pages_${p.start_page}-${p.end_page}.pdf`, file_id: `split_${i}`, file_url: `${claimsUrl}/demo/${scan}` })),
  });
  const splitPath = interpolate(byId.fbfsSplit.data.file_path);
  if (splitPath !== context.variables.data.file.url) throw new Error(`fbfsSplit.file_path resolved to ${splitPath}`);
  await runTransform('prepare');
  const docs = walk(context.variables, byId.docLoop.data.config.arrayPath.split('.'));
  if (!Array.isArray(docs)) throw new Error(`Loop arrayPath ${byId.docLoop.data.config.arrayPath} is not an array`);
  for (let i = 0; i < docs.length; i++) {
    Object.assign(context.variables, { LOOP_ITEM: docs[i], loopCurrentItem: docs[i], loopCurrentIndex: i, loopTotalItems: docs.length });
    await runHttp('claimLookup');
    await runTransform('rules');
    const r = context.nodeResults.rules.data;
    if (evalIf('needsReview')) {
      console.log(`  REVIEW  p${r.pages} ${r.docType} -> RouteGene "${interpolate(byId.exceptionQueue.data.config.title)}"`);
      r.exceptions.forEach((e) => console.log(`          ${e}`));
    } else {
      await runTransform('archiveRequest');
      await runHttp('archiveDoc');
      await runTransform('filenetRequest');
      await runHttp('filenetCommit');
      await runTransform('attachArchive');
      const a = context.nodeResults.archiveDoc, f = context.nodeResults.attachArchive.data;
      console.log(`          archive: ${a.package.conformance} (${Object.keys(a.package.parts).join(', ')}), redacted ${a.redacted.redaction_count} PII (verified ${a.redacted.verified}) -> FileNet ${f.filenetId}`);
    }
    if (evalIf('needsReview')) {
      // reported above
    } else if (evalIf('screenEntry')) {
      console.log(`  SCREEN  p${r.pages} ${r.docType} -> BrowGene task:\n${interpolate(byId.browgeneFileNote.data.agentTaskDescription).replace(/^/gm, '          ')}`);
    } else {
      await runHttp('postFileNote');
      await runHttp('updateActivity');
      const t = context.nodeResults.updateActivity.task;
      console.log(`  AUTO    p${r.pages} [prio ${r.handling.priority}] ${r.fileNote.category} "${r.fileNote.subject}" -> ${context.nodeResults.postFileNote.fileNote.claimantLineLabel}; task ${t.priority} for ${t.performer}${t.dueAt ? `, due ${t.dueAt} (SLA ${t.slaHours}h)` : ''}`);
    }
  }
  await runTransform('runSummary');
  const s = context.nodeResults.runSummary.data;
  const response = interpolate(byId.webhookResponse.data.staticResponse);
  if (!response || response.documents !== s.documents) throw new Error(`webhookResponse resolved to ${JSON.stringify(response)}`);
  console.log(`${s.sourceFile}: ${s.documents} documents, ${s.autoIndexed} auto-indexed, ${s.sentToReview} to review`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
