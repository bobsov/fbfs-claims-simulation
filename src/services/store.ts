import fs from 'fs';
import path from 'path';
import { buildSeed } from '../seed-data';
import {
  Attachment,
  AttachmentInput,
  AuditEntry,
  ChangeSource,
  Claim,
  ClaimLine,
  ClaimLookupResult,
  Claimant,
  CreateFileNoteInput,
  FileNote,
  Notification,
  ParticipantMatch,
  ReferenceData,
  StoreData,
  Task,
  UpdateTaskInput,
} from '../types';

const DATA_DIR = process.env.FBFS_DATA_DIR ?? path.join(process.cwd(), 'data');
const STORE_FILE = path.join(DATA_DIR, 'fbfs-store.json');
export const ATTACHMENT_DIR = path.join(DATA_DIR, 'attachments');

export const FILE_NOTE_CATEGORIES = [
  'Correspondence',
  'Estimate',
  'Invoice',
  'Legal',
  'Med Bill',
  'Med Report/Rcd',
  'Medical Authorization',
  'Misc',
  'Photos',
  'PIP Benefits Application',
  'Police Report',
  'Recorded Statement',
  'Subrogation',
  'Salvage',
  'Title',
];

const newId = (prefix: string): string => {
  const uuid = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${uuid.replace(/-/g, '').slice(0, 10).toUpperCase()}`;
};

const formatDate = (d: Date): string =>
  `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}/${d.getFullYear()}`;

const addBusinessDays = (from: Date, days: number): Date => {
  const d = new Date(from);
  let added = 0;
  while (added < days) {
    d.setDate(d.getDate() + 1);
    if (d.getDay() !== 0 && d.getDay() !== 6) added++;
  }
  return d;
};

export class HttpError extends Error {
  constructor(public status: number, public code: string, message: string) {
    super(message);
  }
}

class Store {
  private data: StoreData;

  constructor() {
    fs.mkdirSync(ATTACHMENT_DIR, { recursive: true });
    this.data = fs.existsSync(STORE_FILE) ? (JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as StoreData) : buildSeed();
    this.save();
  }

  private save(): void {
    fs.writeFileSync(STORE_FILE, JSON.stringify(this.data, null, 2));
  }

  private audit(entry: Omit<AuditEntry, 'id' | 'at'>): void {
    this.data.audit.unshift({ id: newId('AUD'), at: new Date().toISOString(), ...entry });
    this.data.audit = this.data.audit.slice(0, 500);
  }

  /** Raw store access for the FileNet simulation (same JSON file, same reset). */
  rawData(): StoreData {
    return this.data;
  }

  persist(): void {
    this.save();
  }

  /** Download a URL into the attachments area (http/https only); keeps just the link if it can't be fetched. */
  async storeRemoteFile(url: string, fileName: string): Promise<{ storedFile?: string; size: number }> {
    const inline = url.match(/^data:([^;,]+)?;base64,(.*)$/s);
    const att = inline
      ? await this.storeAttachment({ fileName, contentBase64: inline[2], contentType: inline[1] })
      : await this.storeAttachment({ fileName, url });
    if (!att.storedFile) return { size: 0 };
    return { storedFile: att.storedFile, size: fs.statSync(path.join(ATTACHMENT_DIR, att.storedFile)).size };
  }

  reset(): void {
    for (const f of fs.readdirSync(ATTACHMENT_DIR)) fs.unlinkSync(path.join(ATTACHMENT_DIR, f));
    this.data = buildSeed();
    this.save();
  }

  stats(): Record<string, number> {
    return {
      claims: this.data.claims.length,
      fileNotes: this.data.fileNotes.length,
      tasks: this.data.tasks.length,
      openTasks: this.data.tasks.filter((t) => t.status === 'Open').length,
    };
  }

  reference(): ReferenceData {
    return {
      categories: FILE_NOTE_CATEGORIES,
      subcategories: ['Documentation', 'Medical', 'Coverage', 'Liability', 'Payment'],
      accessLevels: ['General', 'Sensitive', 'Restricted'],
      priorities: ['Low', 'Medium', 'High', 'Urgent'],
      taskTypes: ['Review File Note', 'Contact Claimant', 'Make Payment', 'Diary'],
      employees: this.data.employees,
    };
  }

  listClaims(q?: string): Claim[] {
    if (!q) return this.data.claims;
    const needle = q.trim().toUpperCase();
    return this.data.claims.filter(
      (c) =>
        c.claimNumber.includes(needle) ||
        c.policyNumber.toUpperCase().includes(needle) ||
        c.insured.includes(needle) ||
        c.claimants.some((p) => p.name.includes(needle)),
    );
  }

  /** Accepts the claim number as printed on a document, including line suffixes (A520566P01 -> A520566P00). */
  findClaim(raw: string): Claim | undefined {
    const n = raw.replace(/[^A-Z0-9]/gi, '').toUpperCase();
    const exact = this.data.claims.find((c) => c.claimNumber === n);
    if (exact) return exact;
    const m = n.match(/^([A-Z]\d{6})([A-Z])\d{2}$/);
    return m ? this.data.claims.find((c) => c.claimNumber.startsWith(m[1] + m[2])) : undefined;
  }

  getClaim(raw: string): Claim {
    const claim = this.findClaim(raw);
    if (!claim) throw new HttpError(404, 'CLAIM_NOT_FOUND', `Claim ${raw} not found`);
    return claim;
  }

  findLine(claim: Claim, lineId: string): { claimant: Claimant; line: ClaimLine } | undefined {
    for (const claimant of claim.claimants) {
      const l = claimant.lines.find((x) => x.id === lineId);
      if (l) return { claimant, line: l };
    }
    return undefined;
  }

  lineLabel(claimant: Claimant, l: ClaimLine): string {
    return `${claimant.name} / ${l.coverage} - ${l.lineNumber}${l.vehicle ? ` - ${l.vehicle}` : ''}`;
  }

  /** Claim search as the indexer uses it: by claim number first, then by participant last/first name. */
  lookup(claimNumber?: string, lastName?: string, firstName?: string): ClaimLookupResult {
    const byNumber = claimNumber ? this.findClaim(claimNumber) : undefined;
    if (byNumber) return { matchedBy: 'claimNumber', claims: [byNumber] };
    if (!lastName && !firstName) return { matchedBy: 'none', claims: [] };
    const numbers = [...new Set(this.searchParticipants(lastName, firstName).map((m) => m.claimNumber))];
    return { matchedBy: numbers.length ? 'name' : 'none', claims: this.data.claims.filter((c) => numbers.includes(c.claimNumber)) };
  }

  searchParticipants(lastName?: string, firstName?: string): ParticipantMatch[] {
    const last = (lastName ?? '').trim().toUpperCase();
    const first = (firstName ?? '').trim().toUpperCase();
    if (!last && !first) throw new HttpError(400, 'VALIDATION', 'lastName or firstName is required');
    const matches: ParticipantMatch[] = [];
    for (const c of this.data.claims) {
      for (const p of c.claimants) {
        const parts = p.name.split(/\s+/);
        const pLast = parts[parts.length - 1];
        const pFirst = parts[0];
        if ((!last || pLast === last) && (!first || pFirst === first)) {
          matches.push({ claimNumber: c.claimNumber, claimStatus: c.status, insured: c.insured, claimantId: p.id, claimantName: p.name, lines: p.lines });
        }
      }
    }
    return matches;
  }

  private async storeAttachment(input: AttachmentInput): Promise<Attachment> {
    const id = newId('ATT');
    const att: Attachment = { id, fileName: input.fileName, description: input.description, url: input.url, contentType: input.contentType };
    let bytes: Buffer | undefined;
    if (input.contentBase64) {
      bytes = Buffer.from(input.contentBase64.replace(/^data:[^,]+,/, ''), 'base64');
    } else if (input.url && /^https?:\/\//i.test(input.url)) {
      // Keep a copy like the real claims system does; if the source isn't reachable, keep the link only.
      try {
        const res = await fetch(input.url, { signal: AbortSignal.timeout(20000) });
        if (res.ok) bytes = Buffer.from(await res.arrayBuffer());
        // A login / error page returned with HTTP 200 is not the document: keep the link only.
        if (bytes && /^\s*<(!doctype|html)/i.test(bytes.subarray(0, 64).toString('utf8'))) bytes = undefined;
      } catch {
        bytes = undefined;
      }
    }
    if (bytes) {
      const stored = `${id}-${path.basename(input.fileName).replace(/[^\w.\-]/g, '_')}`;
      fs.writeFileSync(path.join(ATTACHMENT_DIR, stored), bytes);
      att.storedFile = stored;
      att.sourceUrl = input.url;
      att.url = `/attachments/${stored}`;
    }
    return att;
  }

  listFileNotes(claimNumber?: string): FileNote[] {
    return claimNumber ? this.data.fileNotes.filter((n) => n.claimNumber === claimNumber) : this.data.fileNotes;
  }

  async createFileNote(rawClaim: string, input: CreateFileNoteInput, source: ChangeSource): Promise<{ fileNote: FileNote; task: Task }> {
    const claim = this.getClaim(rawClaim);
    if (!input.category || !FILE_NOTE_CATEGORIES.includes(input.category)) {
      throw new HttpError(400, 'VALIDATION', `category must be one of: ${FILE_NOTE_CATEGORIES.join(', ')}`);
    }
    if (!input.subject?.trim()) throw new HttpError(400, 'VALIDATION', 'subject is required');

    let label = 'All';
    if (input.claimantLineId) {
      const found = this.findLine(claim, input.claimantLineId);
      if (!found) throw new HttpError(400, 'VALIDATION', `claimantLineId ${input.claimantLineId} is not on claim ${claim.claimNumber}`);
      label = this.lineLabel(found.claimant, found.line);
    }

    const actor = input.createdBy ?? (source === 'API' ? 'Solvrays Indexing' : 'Mailroom Indexing');
    const now = new Date();
    const fileNote: FileNote = {
      id: newId('FN'),
      claimNumber: claim.claimNumber,
      category: input.category,
      subcategory: input.subcategory ?? 'Documentation',
      claimantLineId: input.claimantLineId ?? null,
      claimantLineLabel: label,
      participants: input.participants ?? [],
      access: input.access ?? 'General',
      subject: input.subject.trim(),
      note: (input.note ?? input.subject).trim(),
      attachments: await Promise.all((input.attachments ?? []).map((a) => this.storeAttachment(a))),
      notified: input.notify ?? [],
      createdBy: actor,
      createdAt: now.toISOString(),
      source,
    };

    // Saving a file note generates a "Review File Note" activity for the claim owner, as in the FBFS claims system.
    const task: Task = {
      id: newId('TSK'),
      claimNumber: claim.claimNumber,
      fileNoteId: fileNote.id,
      name: fileNote.subject,
      comments: '',
      category: fileNote.category,
      type: 'Review File Note',
      access: fileNote.access,
      priority: 'Medium',
      source: 'Servicing',
      mandatory: false,
      level: input.claimantLineId ? label.replace(' / ', ' -') : `Claim: ${claim.claimNumber}`,
      performer: claim.owner,
      status: 'Open',
      dueDate: formatDate(addBusinessDays(now, 2)),
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      updatedBy: actor,
    };

    this.data.fileNotes.unshift(fileNote);
    this.data.tasks.unshift(task);
    for (const recipient of fileNote.notified) {
      const n: Notification = {
        id: newId('NTF'),
        recipient,
        claimNumber: claim.claimNumber,
        message: `New file note on ${claim.claimNumber}: ${fileNote.subject}`,
        fileNoteId: fileNote.id,
        createdAt: now.toISOString(),
        read: false,
      };
      this.data.notifications.unshift(n);
    }
    this.audit({ actor, source, action: 'FILE_NOTE_CREATED', claimNumber: claim.claimNumber, detail: `${fileNote.category}: ${fileNote.subject} [${label}]` });
    this.save();
    return { fileNote, task };
  }

  listTasks(filter: { claimNumber?: string; performer?: string; status?: string }): Task[] {
    return this.data.tasks.filter(
      (t) =>
        (!filter.claimNumber || t.claimNumber === filter.claimNumber) &&
        (!filter.performer || t.performer.toLowerCase() === filter.performer.toLowerCase()) &&
        (!filter.status || t.status.toLowerCase() === filter.status.toLowerCase()),
    );
  }

  getTask(id: string): Task {
    const t = this.data.tasks.find((x) => x.id === id);
    if (!t) throw new HttpError(404, 'TASK_NOT_FOUND', `Task ${id} not found`);
    return t;
  }

  updateTask(id: string, input: UpdateTaskInput, source: ChangeSource): Task {
    const t = this.getTask(id);
    const ref = this.reference();
    if (input.priority && !ref.priorities.includes(input.priority)) throw new HttpError(400, 'VALIDATION', 'invalid priority');
    if (input.performer && !this.data.employees.some((e) => e.name === input.performer)) {
      throw new HttpError(400, 'VALIDATION', `unknown performer ${input.performer}`);
    }
    const changes: string[] = [];
    for (const key of ['name', 'comments', 'priority', 'performer', 'status', 'level'] as const) {
      const v = input[key];
      if (v !== undefined && v !== t[key]) {
        changes.push(`${key}: ${t[key]} -> ${v}`);
        (t as unknown as Record<string, unknown>)[key] = v;
      }
    }
    if (input.slaHours !== undefined && input.slaHours !== null) {
      const hours = Number(input.slaHours);
      if (!Number.isFinite(hours) || hours <= 0 || hours > 24 * 30) throw new HttpError(400, 'VALIDATION', 'slaHours must be between 0 and 720');
      const due = new Date(new Date(t.createdAt).getTime() + hours * 3600_000);
      t.slaHours = hours;
      t.dueAt = due.toISOString();
      t.dueDate = formatDate(due);
      changes.push(`SLA: ${hours}h (due ${t.dueAt})`);
    }
    t.updatedAt = new Date().toISOString();
    t.updatedBy = input.updatedBy ?? (source === 'API' ? 'Solvrays Indexing' : 'Mailroom Indexing');
    this.audit({ actor: t.updatedBy, source, action: 'TASK_UPDATED', claimNumber: t.claimNumber, detail: `${t.name}: ${changes.join('; ') || 'no changes'}` });
    this.save();
    return t;
  }

  listNotifications(recipient?: string): Notification[] {
    return recipient ? this.data.notifications.filter((n) => n.recipient.toLowerCase() === recipient.toLowerCase()) : this.data.notifications;
  }

  listAudit(claimNumber?: string): AuditEntry[] {
    return claimNumber ? this.data.audit.filter((a) => a.claimNumber === claimNumber) : this.data.audit;
  }
}

export const store = new Store();
