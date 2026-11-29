/* Runs the FBFS rules on real split output (pulsegene/out/*.split.json) against the claims simulation lookup API.
 * Usage: node pulsegene/check-split-results.js [http://localhost:8099] */
const fs = require('fs');
const path = require('path');
const { prepareDocuments, applyIndexingRules } = require('./fbfs-indexing-rules.js');

const base = process.argv[2] || 'http://localhost:8099';
const key = process.env.FBFS_API_KEY || 'test-fbfs-api-key-12345';

(async () => {
  const dir = path.join(__dirname, 'out');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.split.json')).sort()) {
    const plan = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).split_plan || [];
    const fileName = f.replace('.split.json', '.pdf');
    const prepared = prepareDocuments(
      { split_results: plan, split_files: plan.map((p) => ({ ...p, file_url: `${base}/demo/${fileName}#${p.start_page}`, filename: fileName })) },
      { fileName },
    );
    console.log(`\n== ${fileName}`);
    for (const doc of prepared.documents) {
      const lookup = await (await fetch(`${base}/api/v1/claims/lookup?${doc.lookupQuery}`, { headers: { 'X-FBFS-API-Key': key } })).json();
      const r = applyIndexingRules(doc, lookup);
      console.log(`  [${r.decision}] p${r.pages} ${r.fileNote.category} | ${r.fileNote.subject} | ${r.lineLabel} | ${r.performer} | ${r.taskUpdate.priority}`);
      [...r.exceptions.map((e) => `EXCEPTION ${e}`), ...r.warnings.map((w) => `note ${w}`)].forEach((m) => console.log(`      ${m}`));
    }
  }
})();
