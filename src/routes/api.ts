import { NextFunction, Request, Response, Router } from 'express';
import { store } from '../services/store';
import { ChangeSource, CreateFileNoteInput, UpdateTaskInput } from '../types';

const sourceOf = (req: Request): ChangeSource => (String(req.headers['x-change-source'] ?? '').toUpperCase() === 'UI' ? 'UI' : 'API');
const q = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v : undefined);

type Handler = (req: Request, res: Response) => unknown;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  Promise.resolve()
    .then(() => fn(req, res))
    .catch(next);
};

export const apiRoutes = Router();

apiRoutes.get('/reference', wrap((_req, res) => res.json(store.reference())));

apiRoutes.get('/claims', wrap((req, res) => res.json({ claims: store.listClaims(q(req.query.q)) })));

apiRoutes.get(
  '/claims/lookup',
  wrap((req, res) => res.json(store.lookup(q(req.query.claimNumber), q(req.query.lastName), q(req.query.firstName)))),
);

apiRoutes.get('/claims/:claimNumber', wrap((req, res) => res.json({ claim: store.getClaim(req.params.claimNumber) })));

apiRoutes.get(
  '/claims/:claimNumber/file-notes',
  wrap((req, res) => res.json({ fileNotes: store.listFileNotes(store.getClaim(req.params.claimNumber).claimNumber) })),
);

apiRoutes.post(
  '/claims/:claimNumber/file-notes',
  wrap(async (req, res) => {
    res.status(201).json(await store.createFileNote(req.params.claimNumber, req.body as CreateFileNoteInput, sourceOf(req)));
  }),
);

apiRoutes.get(
  '/claims/:claimNumber/tasks',
  wrap((req, res) => res.json({ tasks: store.listTasks({ claimNumber: store.getClaim(req.params.claimNumber).claimNumber, status: q(req.query.status) }) })),
);

apiRoutes.get(
  '/participants/search',
  wrap((req, res) => res.json({ matches: store.searchParticipants(q(req.query.lastName), q(req.query.firstName)) })),
);

apiRoutes.get(
  '/tasks',
  wrap((req, res) => res.json({ tasks: store.listTasks({ claimNumber: q(req.query.claimNumber), performer: q(req.query.performer), status: q(req.query.status) }) })),
);

apiRoutes.get('/tasks/:id', wrap((req, res) => res.json({ task: store.getTask(req.params.id) })));

apiRoutes.patch('/tasks/:id', wrap((req, res) => res.json({ task: store.updateTask(req.params.id, req.body as UpdateTaskInput, sourceOf(req)) })));

apiRoutes.get('/notifications', wrap((req, res) => res.json({ notifications: store.listNotifications(q(req.query.recipient)) })));

apiRoutes.get('/audit', wrap((req, res) => res.json({ audit: store.listAudit(q(req.query.claimNumber)) })));

apiRoutes.post(
  '/admin/reset',
  wrap((_req, res) => {
    store.reset();
    res.json({ status: 'reset', stats: store.stats() });
  }),
);
