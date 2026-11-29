/* Dry-runs dist/fbfs-mailroom-indexing.json without PulseGene: executes the flow's Transform scripts with the same
 * sandbox wrapper as svg-solvrays transform.ts, evaluates the If condition, resolves {{...}} templates and sends the
 * HTTP requests to the claims simulation. The ScribeGene step is replayed from pulsegene/out/<scan>.split.json.
 * Usage: node pulsegene/dry-run.js SCAN-20261120-0004.pdf [http://localhost:8099] */
const fs = require('fs');
const path = require('path');

const scan = process.argv[2] || 'SCAN-20261120-BATCH.pdf';
const claimsUrl = process.argv[3] || 'http://localhost:8099';
const flow = JSON.parse(fs.readFileSync(path.join(__dirname, 'dist', 'fbfs-mailroom-indexing.json'), 'utf8'));
const byId = Object.fromEntries(flow.nodes.map((n) => [n.id, n]));
const context = { variables: { data: { file: { name: scan, type: 'application/pdf', url: `${claimsUrl}/demo/${scan}` } }, FBFS_CLAIMS_URL: claimsUrl, FBFS_SCREEN_ENTRY: process.env.FBFS_SCREEN_ENTRY || 'none' }, nodeResults: {} };

const resolvePath = (expr) => expr.split('.').reduce((o, k) => (o == null ? undefined : o[k]), { ...context.variables, ...context.nodeResults });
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
  context.nodeResults[id] = data;
  if (byId[id] && byId[id].data.outputAs) context.variables[byId[id].data.outputAs] = data;
};

async function runTransform(id) {
  const script = byId[id].data.script;
  const keys = Object.keys(context.variables).filter((k) => !['LOOP_ITEM', 'loopCurrentItem', 'loopCurrentIndex', 'loopTotalItems', 'input', 'context'].includes(k) && /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(k));
  const wrapped = `const input = arguments[0]; const context = arguments[1];
    const LOOP_ITEM = context.variables?.LOOP_ITEM; const loopCurrentItem = context.variables?.loopCurrentItem;
    const loopCurrentIndex = context.variables?.loopCurrentIndex; const loopTotalItems = context.variables?.loopTotalItems;
    ${keys.map((k) => `const ${k} = context.variables['${k}'];`).join('\n')}
    return (async () => { try { ${script} } catch (error) { throw new Error('Transform script error: ' + error.message); } })();`;
  store(id, await new Function(wrapped)({}, context));
}

async function runHttp(id) {
  const d = byId[id].data;
  const url = interpolate(d.url);
  const headers = Object.fromEntries(Object.entries(d.headers).map(([k, v]) => [k, interpolate(v)]));
  const body = d.body ? interpolate(d.body) : undefined;
  const res = await fetch(url, { method: d.method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json();
  if (!res.ok) throw new Error(`${id} ${d.method} ${url} -> ${res.status} ${JSON.stringify(json)}`);
  store(id, json);
}

const evalIf = (id) => {
  const fn = new Function('nodeResults', `return (${byId[id].data.condition});`);
  return !!fn(context.nodeResults);
};

(async () => {
  await runTransform('intake');
  const split = JSON.parse(fs.readFileSync(path.join(__dirname, 'out', scan.replace('.pdf', '.split.json')), 'utf8'));
  // Shape of the PulseGene ScribeGene split_pdf result (split_results + split_files with ClouGene URLs).
  store('fbfsSplit', {
    ...split,
    split_results: split.split_plan,
    split_files: split.split_plan.map((p, i) => ({ doc_type: p.doc_type, start_page: p.start_page, end_page: p.end_page, filename: `${p.doc_type}_pages_${p.start_page}-${p.end_page}.pdf`, file_id: `split_${i}`, file_url: `${claimsUrl}/demo/${scan}` })),
  });
  await runTransform('prepare');
  const docs = interpolate(`{{${byId.docLoop.data.config.arrayPath}}}`);
  for (let i = 0; i < docs.length; i++) {
    Object.assign(context.variables, { LOOP_ITEM: docs[i], loopCurrentItem: docs[i], loopCurrentIndex: i, loopTotalItems: docs.length });
    await runHttp('claimLookup');
    await runTransform('rules');
    const r = context.nodeResults.rules;
    if (evalIf('needsReview')) {
      console.log(`  REVIEW  p${r.pages} ${r.docType} -> RouteGene "${interpolate(byId.exceptionQueue.data.config.title)}"`);
      r.exceptions.forEach((e) => console.log(`          ${e}`));
    } else if (evalIf('screenEntry')) {
      console.log(`  SCREEN  p${r.pages} ${r.docType} -> BrowGene task:\n${interpolate(byId.browgeneFileNote.data.agentTaskDescription).replace(/^/gm, '          ')}`);
    } else {
      await runHttp('postFileNote');
      await runHttp('updateActivity');
      const t = context.nodeResults.updateActivity.task;
      console.log(`  AUTO    p${r.pages} ${r.fileNote.category} "${r.fileNote.subject}" -> ${context.nodeResults.postFileNote.fileNote.claimantLineLabel}; task ${t.priority} for ${t.performer}`);
    }
  }
  await runTransform('runSummary');
  const s = context.nodeResults.runSummary;
  console.log(`${s.sourceFile}: ${s.documents} documents, ${s.autoIndexed} auto-indexed, ${s.sentToReview} to review`);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
