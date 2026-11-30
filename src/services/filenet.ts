/**
 * FileNet P8 Content Services GraphQL — demo subset of the IBM schema (createDocument, document,
 * repositoryObjects) so PulseGene can commit indexed documents with the same mutation shape.
 * Differences from the product: content is passed by URL (subContentTransfer.contentUrl) instead of a
 * multipart Upload, and the where clause supports `Prop = 'value'` terms joined with AND.
 */
import fs from 'fs';
import path from 'path';
import { buildSchema, graphql } from 'graphql';
import { FileNetDocument, FileNetProperty, StoreData } from '../types';

export const FILENET_REPOSITORY = 'FBFSOS';

const sdl = `
  type Property { identifier: String!, value: String }
  type ContentElement { elementSequenceNumber: Int!, contentType: String!, retrievalName: String!, contentSize: Int!, downloadUrl: String! }
  type Document {
    id: ID!, name: String!, className: String!, folderPath: String!, majorVersionNumber: Int!, minorVersionNumber: Int!,
    versionStatus: String!, creator: String!, dateCreated: String!, properties: [Property!]!, contentElements: [ContentElement!]!,
    property(identifier: String!): String
  }
  type RepositoryObjectSet { independentObjects: [Document!]!, pageSize: Int! }
  input PropertyIdentifierAndScalarValue { identifier: String!, value: String }
  input SubContentTransferInput { contentUrl: String! }
  input ContentElementInput { type: String, contentType: String!, retrievalName: String, subContentTransfer: SubContentTransferInput! }
  input ContentElementListInput { replace: [ContentElementInput!]! }
  input DocumentPropertiesInput { name: String!, properties: [PropertyIdentifierAndScalarValue!], contentElements: ContentElementListInput }
  input CheckinActionInput { checkinMinorVersion: Boolean }
  type Query {
    document(repositoryIdentifier: String!, identifier: String!): Document
    repositoryObjects(repositoryIdentifier: String!, from: String!, where: String, pageSize: Int): RepositoryObjectSet!
  }
  type Mutation {
    createDocument(repositoryIdentifier: String!, fileInFolderIdentifier: String, classIdentifier: String,
      documentProperties: DocumentPropertiesInput!, checkinAction: CheckinActionInput): Document!
  }
`;

const schema = buildSchema(sdl);

interface ContentInput { contentType: string; retrievalName?: string; subContentTransfer: { contentUrl: string } }
interface CreateArgs {
  repositoryIdentifier: string;
  fileInFolderIdentifier?: string;
  classIdentifier?: string;
  documentProperties: { name: string; properties?: FileNetProperty[]; contentElements?: { replace: ContentInput[] } };
  checkinAction?: { checkinMinorVersion?: boolean };
}

const newId = (): string => {
  const hex = (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`).replace(/-/g, '').toUpperCase().padEnd(32, '0');
  return `{${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}}`;
};

const view = (d: FileNetDocument) => ({
  ...d,
  property: ({ identifier }: { identifier: string }) => d.properties.find((p) => p.identifier === identifier)?.value ?? null,
  contentElements: d.contentElements.map((c) => ({
    ...c,
    downloadUrl: c.storedFile ? `/attachments/${c.storedFile}` : c.sourceUrl ?? '',
  })),
});

function matches(d: FileNetDocument, where?: string): boolean {
  if (!where) return true;
  return where.split(/\s+AND\s+/i).every((term) => {
    const m = term.trim().match(/^(\w+)\s*=\s*'([^']*)'$/);
    if (!m) throw new Error(`Unsupported where term: ${term}`);
    const [, prop, value] = m;
    if (prop === 'Id') return d.id === value;
    if (prop === 'ClassName') return d.className === value;
    return d.properties.some((p) => p.identifier === prop && p.value === value);
  });
}

export function createFileNetService(
  data: () => StoreData,
  save: () => void,
  storeContent: (url: string, name: string) => Promise<{ storedFile?: string; size: number }>,
) {
  const docs = (): FileNetDocument[] => (data().filenetDocuments ??= []);
  const rootValue = {
    document: ({ repositoryIdentifier, identifier }: { repositoryIdentifier: string; identifier: string }) => {
      const d = docs().find((x) => x.repositoryIdentifier === repositoryIdentifier && x.id === identifier);
      return d ? view(d) : null;
    },
    repositoryObjects: ({ repositoryIdentifier, from, where, pageSize }: { repositoryIdentifier: string; from: string; where?: string; pageSize?: number }) => {
      if (!/^Document\b/i.test(from.trim())) throw new Error('Only "from: Document" is supported');
      const hits = docs().filter((d) => d.repositoryIdentifier === repositoryIdentifier && matches(d, where));
      return { independentObjects: hits.slice(0, pageSize ?? 50).map(view), pageSize: pageSize ?? 50 };
    },
    createDocument: async (args: CreateArgs) => {
      if (args.repositoryIdentifier !== FILENET_REPOSITORY) throw new Error(`Unknown repository ${args.repositoryIdentifier}`);
      const elements = args.documentProperties.contentElements?.replace ?? [];
      const contentElements = await Promise.all(
        elements.map(async (c, i) => {
          const name = c.retrievalName || `${args.documentProperties.name}-${i + 1}.pdf`;
          const stored = await storeContent(c.subContentTransfer.contentUrl, name);
          return { elementSequenceNumber: i, contentType: c.contentType, retrievalName: name, contentSize: stored.size, sourceUrl: c.subContentTransfer.contentUrl, storedFile: stored.storedFile };
        }),
      );
      const doc: FileNetDocument = {
        id: newId(),
        repositoryIdentifier: args.repositoryIdentifier,
        className: args.classIdentifier || 'Document',
        name: args.documentProperties.name,
        folderPath: args.fileInFolderIdentifier || '/Unfiled',
        majorVersionNumber: args.checkinAction?.checkinMinorVersion ? 0 : 1,
        minorVersionNumber: args.checkinAction?.checkinMinorVersion ? 1 : 0,
        versionStatus: args.checkinAction?.checkinMinorVersion ? 'IN_PROCESS' : 'RELEASED',
        creator: 'svc_solvrays',
        dateCreated: new Date().toISOString(),
        properties: args.documentProperties.properties ?? [],
        contentElements,
      };
      docs().unshift(doc);
      save();
      return view(doc);
    },
  };

  return {
    execute: (query: string, variables?: Record<string, unknown>, operationName?: string) =>
      graphql({ schema, source: query, rootValue, variableValues: variables, operationName }),
    list: (): FileNetDocument[] => docs(),
    sdl,
  };
}

export const fileNameSafe = (name: string): string => path.basename(name).replace(/[^\w.-]/g, '_');
export const ensureDir = (dir: string): void => void fs.mkdirSync(dir, { recursive: true });
