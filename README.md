# svg-fbfs-claims-simulation

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/bobsov/fbfs-claims-simulation)

Simulated Farm Bureau Financial Services (FBFS) claims admin system (Claim Tree, claimant lines, File Notes,
"Review File Note" activities) plus the Solvrays mailroom-indexing assets for the FBFS demo:

| Path | What |
|---|---|
| `src/`, `public/` | Claims simulation (Express + static UI), port **8099**, JSON store in `data/` |
| `sample-documents/` | Cleaned scan PDFs (see key below) |
| `pulsegene/splitting-instruction.md` | ScribeGene `split_pdf` instruction: split + classify + extract in one Gemini pass |
| `pulsegene/fbfs-indexing-rules.js` | FBFS rules (claim suffix → line, templates, owners, priorities, exceptions). Embedded in the flow's Transform nodes |
| `pulsegene/build-workflow.js` | Builds `pulsegene/dist/fbfs-mailroom-indexing.zip` (PulseGene import) |
| `pulsegene/test_split_prompt.py` | Runs the instruction against Vertex exactly like ScribeGene does → `pulsegene/out/*.split.json` |
| `pulsegene/check-split-results.js` | Runs the rules on those real outputs against the simulation |
| `pulsegene/dry-run.js` | Executes the built flow (Transforms, If, HTTP) without PulseGene, replaying the ScribeGene step |

## Run

```bash
npm install
npm run dev            # http://localhost:8099  (API key header X-FBFS-API-Key, default test-fbfs-api-key-12345)
npm test               # rules unit tests (the 5 FBFS examples + exceptions)
npm run reset          # back to the seeded claims (also: Utilities > Reset demo data)
```

Docker: `docker build -t svg-fbfs-claims-simulation . && docker run -p 8099:8099 svg-fbfs-claims-simulation`.
Render: `render.yaml` blueprint (button above). The free plan sleeps and its disk is ephemeral, so the store goes
back to the seed on every restart; open the URL a few minutes before the demo and use **Reset Demo** (top right on
every page) between rehearsals. Copy the generated `FBFS_API_KEY` from the Render dashboard into the PulseGene global.

## API (`/api/v1`, header `X-FBFS-API-Key`)

| Method | Path | Notes |
|---|---|---|
| GET | `/claims/lookup?claimNumber=&lastName=&firstName=` | Claim number first (any suffix, e.g. `A520566P01` → `A520566P00`), then participant name |
| GET | `/claims/:claimNumber` | Full claim with claimants and lines |
| POST | `/claims/:claimNumber/file-notes` | `{category, subcategory, claimantLineId, subject, note, attachments:[{fileName,url\|contentBase64}], notify[]}`. Creates the note **and** a "Review File Note" task (Medium, claim owner), like the FBFS system. URL attachments are downloaded and stored |
| PATCH | `/tasks/:id` | `{priority, performer, comments, status, name}` |
| GET | `/tasks`, `/notifications`, `/audit`, `/reference` | |
| POST | `/admin/reset` | |

## Scan key (file names are scanner-style on purpose)

| File | Content | Expected result (from the FBFS deck) |
|---|---|---|
| `SCAN-20261120-0001` | Ex 1 Signed Domestic Return Receipt | Misc · "Signed Domestic Return Receipt Received 11/17/2026" · Natsuyo Bisking Collision-04 · Terry Burkle |
| `-0002` | Ex 2 Iowa title + mailing page (`A520566P01`) | Title · "Title for 2012 Dodge Durango" · Sherra Brogna Collision-01 · Jenny Miner |
| `-0003` | Ex 3 WC CMS-1500 + radiology report | Med Bill · "Med Bill-Allina Health System-7.21.26" · Vinata Coren WC-01 · High · claim owner (WC queue) |
| `-0004` | Ex 4 CMS-1500 + EMS report | **2 notes**: Med Bill (High) + Med Rpt (Medium) "County of Ellis-6.6.26" · Neelofar Buckley PIP-04 · Nicole Howard |
| `-0005` | Ex 5 PIP application + HIPAA auth (2 patients) | **2 notes**: PIP App → Anoop Bonus PIP-07; Med Auth → Pola Bonus PIP-04 (line Closed → reopen note on the task) · Mike Kiser |
| `-0006` | Title without the mailing page (no claim number) | Found by name search → Collision-01 picked by rule |
| `-0007` | Attorney letter of representation, unknown claimant | Exception → RouteGene review queue |
| `-BATCH` | 0001–0005 as one 14-page scan | 7 documents split and indexed in one run |

Cleaning applied to the FBFS samples: claim loss dates/descriptions aligned with the documents, EMS page 2 header
("Ziegler, Chance" → "Buckley, Neelofar"), red callout labels removed from the title, all composites cut into pages.

## PulseGene setup (target environment)

1. Deploy the simulation where the PulseGene worker **and** BrowGene can reach it.
2. PulseGene → Globals: `FBFS_CLAIMS_URL` (worker → simulation; defaults to https://svg-fbfs-claims-simulation.onrender.com), `FBFS_CLAIMS_UI_URL` (BrowGene browser → simulation,
   if different), `FBFS_API_KEY`, optional `FBFS_SCREEN_ENTRY` (default `VEHICLE_TITLE`; `none` = API only;
   comma list of doc types entered on screen by BrowGene).
3. `node pulsegene/build-workflow.js`, import `pulsegene/dist/fbfs-mailroom-indexing.zip`, open
   **Mailroom Exception Queue** and pick the board/status (create an "FBFS Mailroom Exceptions" board), publish.
4. ClouGene → Network mount (or SFTP) scheduler on the scan folder with a webhook to
   `POST /api/proxy/pulse-gene/prompt/fbfs_mailroom_indexing` (Bearer API key). Payload `data.file.url` is used;
   a manual run can send `{"file_url": "<url>", "file_name": "SCAN-20261120-0004.pdf"}`
   (the simulation serves the scans at `/demo/<file>`).
5. Received dates for the PIP/Med Auth notes come from the scan file name (`SCAN-YYYYMMDD-…`), else today.

Flow: Workflow Settings → Intake → ScribeGene `split_pdf` (Vertex, creates split PDFs in ClouGene
`fbfs-mailroom/indexed`) → pair splits + fields → **Loop**: claims lookup → FBFS rules → If review →
RouteGene exception | If screen entry → BrowGene | POST File Note → PATCH activity (priority/performer/comments)
→ Run Summary. The ScribeGene node's HTTP timeout is 60 s; the 14-page batch took ~29 s in testing.

## Rehearsal without the full stack

```bash
GOOGLE_APPLICATION_CREDENTIALS=../svg-scribegene/creds/service-account.json \
  ../svg-scribegene/venv/bin/python pulsegene/test_split_prompt.py     # real Gemini split/extract, ~10-30 s per scan
node pulsegene/check-split-results.js                                  # rules on real output
node pulsegene/dry-run.js SCAN-20261120-BATCH.pdf                      # flow scripts + real writes into the simulation
```

## Demo talk track (~20 min)

1. **Today (2 min)**: one of their claims in the simulation (A512364P00); the indexer reads the scan, finds the
   claim, works out the line from the suffix, splits stapled forms, types the note, fixes the activity. 5 screens per document.
2. **Drop the batch (3 min)**: copy `SCAN-20261120-BATCH.pdf` into the scan folder; show the PulseGene run live.
3. **Explain the reasoning (5 min)**: ScribeGene output per document: type, pages, claim number + where it was found,
   names. The rules are explicit and auditable: `C/P/W` + line digits, `00` → name match, owner rules (WC/claim owner
   vs PIP line owner), priorities, bill/report split for PIP but not WC.
4. **Claims system (5 min)**: Home → Indexing Activity; open A513004P00 (bill + report split, High/Medium);
   A512364P00 (two patients → two lines; closed-line note on the task); Tasks list grouped by claim.
5. **Screen entry (3 min)**: BrowGene enters the title note in the UI (no API needed for systems without one).
6. **Exceptions (2 min)**: `-0006` (no claim number → name search) and `-0007` (unknown → RouteGene queue with the
   proposed indexing and the document attached).

Position it as an acceleration layer on top of their claims system, not a replacement.

## Open questions for FBFS

- Ex 3 rule says line "VINATA COREN – WC-01", their screenshot shows "(1) All" (we follow the written rule).
- "Received" dates (11/20/2026) aren't on the paper: scan date, mailroom stamp, or batch date?
- Indexing to **Closed** lines (Pola Bonus line 04 is Closed in their system): index and flag, or route for reopen?
- Ex 5 rules copy "medical bill received" for the PIP application notification (copy-paste?).
- Ex 5 pages say "of 4" but 3 pages were provided.
- Do they have a claims API, or is screen entry (BrowGene/DeskGene) the integration path?
