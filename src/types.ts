export type LineStatus = 'Open' | 'Closed';
export type ClaimFileStatus = 'Open' | 'Closed';
export type TaskStatus = 'Open' | 'Completed';
export type TaskPriority = 'Low' | 'Medium' | 'High' | 'Urgent';
export type NoteAccess = 'General' | 'Sensitive' | 'Restricted';
export type ChangeSource = 'UI' | 'API';

export interface Employee {
  id: string;
  name: string;
  team: string;
  isQueue?: boolean;
}

export interface ClaimLine {
  id: string;
  lineNumber: string;
  coverage: string;
  coverageCode?: string;
  vehicle?: string;
  status: LineStatus;
  lineOwner: string;
}

export interface Claimant {
  id: string;
  name: string;
  roles: string[];
  orgType: 'Person' | 'Business';
  gender?: string;
  dateOfBirth?: string;
  address?: string;
  lines: ClaimLine[];
}

export interface Claim {
  claimNumber: string;
  policyNumber: string;
  insured: string;
  dateOfLoss: string;
  dateReported: string;
  owner: string;
  claimType: string;
  lineOfBusiness: string;
  reasonForCall: string;
  company: string;
  status: ClaimFileStatus;
  complexity: string;
  claimSourceType: string;
  reportedBy: string;
  reportedTo: string;
  lossDescription: string;
  claimants: Claimant[];
}

export interface Attachment {
  id: string;
  fileName: string;
  description?: string;
  url?: string;
  storedFile?: string;
  sourceUrl?: string;
  contentType?: string;
}

export interface FileNote {
  id: string;
  claimNumber: string;
  category: string;
  subcategory: string;
  claimantLineId: string | null;
  claimantLineLabel: string;
  participants: string[];
  access: NoteAccess;
  subject: string;
  note: string;
  attachments: Attachment[];
  notified: string[];
  createdBy: string;
  createdAt: string;
  source: ChangeSource;
}

export interface Task {
  id: string;
  claimNumber: string;
  fileNoteId?: string;
  name: string;
  comments: string;
  category: string;
  type: string;
  access: NoteAccess;
  priority: TaskPriority;
  source: string;
  mandatory: boolean;
  level: string;
  performer: string;
  status: TaskStatus;
  dueDate: string;
  /** Set when the task has an SLA in hours (e.g. checks: 3): exact due time = createdAt + slaHours. */
  dueAt?: string;
  slaHours?: number;
  createdAt: string;
  updatedAt: string;
  updatedBy: string;
}

export interface Notification {
  id: string;
  recipient: string;
  claimNumber: string;
  message: string;
  fileNoteId?: string;
  createdAt: string;
  read: boolean;
}

export interface AuditEntry {
  id: string;
  at: string;
  actor: string;
  source: ChangeSource;
  action: string;
  claimNumber?: string;
  detail: string;
}

export interface FileNetContentElement {
  elementSequenceNumber: number;
  contentType: string;
  retrievalName: string;
  contentSize: number;
  sourceUrl?: string;
  storedFile?: string;
}

export interface FileNetProperty {
  identifier: string;
  value: string | null;
}

export interface FileNetDocument {
  id: string;
  repositoryIdentifier: string;
  className: string;
  name: string;
  folderPath: string;
  majorVersionNumber: number;
  minorVersionNumber: number;
  versionStatus: 'RELEASED' | 'IN_PROCESS';
  creator: string;
  dateCreated: string;
  properties: FileNetProperty[];
  contentElements: FileNetContentElement[];
}

export interface StoreData {
  filenetDocuments?: FileNetDocument[];
  claims: Claim[];
  employees: Employee[];
  fileNotes: FileNote[];
  tasks: Task[];
  notifications: Notification[];
  audit: AuditEntry[];
}

export interface ReferenceData {
  categories: string[];
  subcategories: string[];
  accessLevels: NoteAccess[];
  priorities: TaskPriority[];
  taskTypes: string[];
  employees: Employee[];
}

export interface AttachmentInput {
  fileName: string;
  description?: string;
  url?: string;
  contentBase64?: string;
  contentType?: string;
}

export interface CreateFileNoteInput {
  category: string;
  subcategory?: string;
  claimantLineId?: string | null;
  participants?: string[];
  access?: NoteAccess;
  subject: string;
  note?: string;
  attachments?: AttachmentInput[];
  notify?: string[];
  createdBy?: string;
}

export interface UpdateTaskInput {
  name?: string;
  comments?: string;
  priority?: TaskPriority;
  performer?: string;
  status?: TaskStatus;
  level?: string;
  updatedBy?: string;
  slaHours?: number;
}

export interface ParticipantMatch {
  claimNumber: string;
  claimStatus: ClaimFileStatus;
  insured: string;
  claimantId: string;
  claimantName: string;
  lines: ClaimLine[];
}

export interface ClaimLookupResult {
  matchedBy: 'claimNumber' | 'name' | 'none';
  claims: Claim[];
}
