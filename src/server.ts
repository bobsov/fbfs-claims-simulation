import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { apiRoutes } from './routes/api';
import { ATTACHMENT_DIR, HttpError, store } from './services/store';
import { createFileNetService } from './services/filenet';

const app = express();
const PORT = process.env.PORT ?? 8099;
const API_KEY = process.env.FBFS_API_KEY ?? 'test-fbfs-api-key-12345';

app.use(cors());
app.use(express.json({ limit: '60mb' }));

app.get('/health', (_req: Request, res: Response) => {
  res.json({ status: 'healthy', service: 'svg-fbfs-claims-simulation', version: '1.0.0', timestamp: new Date().toISOString(), store: store.stats() });
});

// The simulated claims UI is the "screen" the indexer (or BrowGene) works in; it gets the demo key from here.
app.get('/config.js', (_req: Request, res: Response) => {
  res.type('application/javascript').send(`window.FBFS_API_KEY=${JSON.stringify(API_KEY)};`);
});

const filenet = createFileNetService(() => store.rawData(), () => store.persist(), (url, name) => store.storeRemoteFile(url, name));
const authorized = (req: Request): boolean =>
  req.headers['x-fbfs-api-key'] === API_KEY || req.headers.authorization === `Bearer ${API_KEY}`;

// FileNet P8 Content Services GraphQL (simulated object store FBFSOS); see src/services/filenet.ts
app.post('/content-services/graphql', async (req: Request, res: Response) => {
  if (!authorized(req)) return res.status(401).json({ errors: [{ message: 'Unauthorized' }] });
  const { query, variables, operationName } = req.body ?? {};
  if (typeof query !== 'string') return res.status(400).json({ errors: [{ message: 'query is required' }] });
  const result = await filenet.execute(query, variables, operationName);
  res.status(result.errors?.length && !result.data ? 400 : 200).json(result);
});
app.get('/content-services/schema.graphql', (_req: Request, res: Response) => res.type('text/plain').send(filenet.sdl));

app.use('/api', (req: Request, res: Response, next: NextFunction) => {
  if (req.headers['x-fbfs-api-key'] !== API_KEY) {
    return res.status(401).json({ status: 'ERROR', errorCode: 'UNAUTHORIZED', errorMessage: 'Missing or invalid X-FBFS-API-Key header' });
  }
  next();
});
app.use('/api/v1', apiRoutes);
app.get('/api/v1/filenet/documents', (_req: Request, res: Response) => res.json({ repository: 'FBFSOS', documents: filenet.list() }));

app.use('/attachments', express.static(ATTACHMENT_DIR));
// Sample scans, so a manual PulseGene run can use file_url=<this host>/demo/SCAN-20261120-0004.pdf
app.use('/demo', express.static(path.join(process.cwd(), 'sample-documents')));

const publicDir = fs.existsSync(path.join(__dirname, 'public')) ? path.join(__dirname, 'public') : path.join(process.cwd(), 'public');
app.use(express.static(publicDir));

app.use((_req: Request, res: Response) => {
  res.status(404).json({ status: 'ERROR', errorCode: 'NOT_FOUND', errorMessage: 'Endpoint not found' });
});

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  const status = err instanceof HttpError ? err.status : 500;
  const code = err instanceof HttpError ? err.code : 'INTERNAL_ERROR';
  if (status === 500) console.error(err);
  res.status(status).json({ status: 'ERROR', errorCode: code, errorMessage: err.message });
});

app.listen(PORT, () => {
  console.log(`FBFS Claims simulation running on http://localhost:${PORT} (store: ${JSON.stringify(store.stats())})`);
});
