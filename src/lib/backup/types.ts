export type TransferScope = "INSTITUTION" | "PLATFORM";

export type TransferTarget = {
  scope: TransferScope;
  institutionId: string | null;
};

export type BackupCategoryKey =
  | "questions"
  | "exams"
  | "papers"
  | "templates"
  | "staff"
  | "settings"
  | "bookReports"
  | "taxonomy"
  | "books"
  | "globalQuestions"
  | "plans"
  | "platformSettings"
  | "institutions";

export type BackupModelKey =
  | "question"
  | "media"
  | "exam"
  | "examSlot"
  | "paper"
  | "paperSection"
  | "paperItem"
  | "paperVersion"
  | "paperTemplate"
  | "role"
  | "membership"
  | "teachingAssignment"
  | "invitation"
  | "institution"
  | "examType"
  | "class"
  | "subject"
  | "classSubject"
  | "chapter"
  | "lesson"
  | "book"
  | "bookChapter"
  | "bookPage"
  | "bookPageReport"
  | "plan"
  | "platformSetting";

export type Row = Record<string, unknown>;

export type UserRecord = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
};

export type ModelRef = {
  field: string;
  model: BackupModelKey;
};

export type BackupModelSpec = {
  key: BackupModelKey;
  /** Prisma model name written into the file. */
  model: string;
  /** Prisma client delegate, e.g. `question` for `db.question`. */
  delegate: string;
  /** Keyset pagination column. */
  orderField: "id" | "key";
  /** Primary key columns, stripped from `update` on restore. */
  pk: readonly string[];
  /** Columns that must be present and non-null on every exported row. */
  required: readonly string[];
  /** Exported columns only — never `{ ...row }`. */
  fields: readonly string[];
  /** Whether the table has an `institutionId` column. */
  hasInstitution: boolean;
  /** Child table without `institutionId`, scoped through this relation. */
  parentRelation?: string;
  requiredRefs?: readonly ModelRef[];
  optionalRefs?: readonly ModelRef[];
  /** User columns remapped through the email → id map on restore. */
  userFields?: readonly string[];
  /** Rows are never deleted by a restore (billing, global config, tenant record). */
  neverDelete?: boolean;
  /** Rows are never created or updated by a restore (the tenant record itself). */
  neverWrite?: boolean;
  /** Child rows embedded into the parent line instead of their own lines. */
  embed?: "questionMedia" | "rolePermissions";
};

export type BackupCategorySpec = {
  key: BackupCategoryKey;
  label: string;
  description: string;
  scope: TransferScope;
  /** Which row set this category covers for its scope. */
  entity: "tenant" | "global";
  group: "content" | "staff" | "settings" | "global" | "institutions";
  models: readonly BackupModelKey[];
  dependsOn: readonly BackupCategoryKey[];
  defaultSelected: boolean;
};

export type BackupHeader = {
  t: "meta";
  format: string;
  version: number;
  scope: TransferScope;
  createdAt: string;
  institution: { id: string; name: string } | null;
  categories: BackupCategoryKey[];
  counts: Record<string, number>;
  appVersion: string;
};

export type MediaLine = {
  t: "media";
  key: string;
  mimeType: string;
  sha256: string;
  data: string;
};

export type RowLine = {
  t: "row";
  c: BackupCategoryKey;
  m: BackupModelKey;
  v: Row;
};

export type UserLine = {
  t: "user";
  v: UserRecord;
};

export type EndLine = {
  t: "end";
  rows: number;
  mediaBytes: number;
  counts: Record<string, number>;
};

export type BackupLine = BackupHeader | RowLine | UserLine | MediaLine | EndLine;

export type ParsedLine =
  | { type: "meta"; value: BackupHeader }
  | { type: "row"; category: BackupCategoryKey; model: BackupModelKey; value: Row }
  | { type: "user"; value: UserRecord }
  | { type: "media"; value: MediaLine }
  | { type: "end"; value: EndLine };
