import type {
  BackupCategoryKey,
  BackupCategorySpec,
  BackupModelKey,
  BackupModelSpec,
  Row,
  TransferTarget,
} from "./types";

export const MODELS: Record<BackupModelKey, BackupModelSpec> = {
  question: {
    key: "question",
    model: "Question",
    delegate: "question",
    orderField: "id",
    pk: ["id"],
    required: ["id", "classId", "subjectId", "classSubjectId", "type", "payload"],
    fields: [
      "id",
      "institutionId",
      "classId",
      "subjectId",
      "classSubjectId",
      "chapterId",
      "lessonId",
      "type",
      "status",
      "language",
      "difficulty",
      "marks",
      "payload",
      "searchText",
      "fingerprint",
      "source",
      "originQuestionId",
      "createdById",
      "version",
      "createdAt",
      "updatedAt",
      "deletedAt",
    ],
    hasInstitution: true,
    requiredRefs: [
      { field: "classId", model: "class" },
      { field: "subjectId", model: "subject" },
      { field: "classSubjectId", model: "classSubject" },
    ],
    optionalRefs: [
      { field: "chapterId", model: "chapter" },
      { field: "lessonId", model: "lesson" },
      { field: "originQuestionId", model: "question" },
    ],
    userFields: ["createdById"],
    embed: "questionMedia",
  },
  media: {
    key: "media",
    model: "MediaAsset",
    delegate: "mediaAsset",
    orderField: "id",
    pk: ["id"],
    required: ["id", "key", "url", "mimeType", "size"],
    fields: [
      "id",
      "institutionId",
      "uploadedById",
      "key",
      "url",
      "mimeType",
      "size",
      "width",
      "height",
      "durationSec",
      "checksum",
      "createdAt",
    ],
    hasInstitution: true,
    userFields: ["uploadedById"],
  },
  exam: {
    key: "exam",
    model: "Exam",
    delegate: "exam",
    orderField: "id",
    pk: ["id"],
    required: ["id", "institutionId", "name"],
    fields: [
      "id",
      "institutionId",
      "examTypeId",
      "name",
      "nameBn",
      "description",
      "status",
      "statusOverride",
      "startDate",
      "endDate",
      "academicYear",
      "createdById",
      "createdAt",
      "updatedAt",
      "deletedAt",
    ],
    hasInstitution: true,
    optionalRefs: [{ field: "examTypeId", model: "examType" }],
    userFields: ["createdById"],
  },
  examSlot: {
    key: "examSlot",
    model: "ExamSlot",
    delegate: "examSlot",
    orderField: "id",
    pk: ["id"],
    required: ["id", "examId", "classId", "subjectId", "paperType"],
    fields: [
      "id",
      "examId",
      "classId",
      "subjectId",
      "paperType",
      "targetCount",
      "targetMarks",
      "createdAt",
    ],
    hasInstitution: false,
    parentRelation: "exam",
    requiredRefs: [
      { field: "examId", model: "exam" },
      { field: "classId", model: "class" },
      { field: "subjectId", model: "subject" },
    ],
  },
  paper: {
    key: "paper",
    model: "Paper",
    delegate: "paper",
    orderField: "id",
    pk: ["id"],
    required: ["id", "institutionId", "classId", "subjectId", "title", "paperType"],
    fields: [
      "id",
      "institutionId",
      "examId",
      "slotId",
      "classId",
      "subjectId",
      "title",
      "setName",
      "setNameBn",
      "paperType",
      "status",
      "totalMarks",
      "durationMin",
      "instructions",
      "createdById",
      "updatedById",
      "finalizedById",
      "finalizedAt",
      "createdAt",
      "updatedAt",
      "deletedAt",
    ],
    hasInstitution: true,
    requiredRefs: [
      { field: "classId", model: "class" },
      { field: "subjectId", model: "subject" },
    ],
    optionalRefs: [
      { field: "examId", model: "exam" },
      { field: "slotId", model: "examSlot" },
    ],
    userFields: ["createdById", "updatedById", "finalizedById"],
  },
  paperSection: {
    key: "paperSection",
    model: "PaperSection",
    delegate: "paperSection",
    orderField: "id",
    pk: ["id"],
    required: ["id", "paperId", "title", "order"],
    fields: ["id", "paperId", "title", "order", "instructions", "payload"],
    hasInstitution: false,
    parentRelation: "paper",
    requiredRefs: [{ field: "paperId", model: "paper" }],
  },
  paperItem: {
    key: "paperItem",
    model: "PaperItem",
    delegate: "paperItem",
    orderField: "id",
    pk: ["id"],
    required: ["id", "paperId", "questionId", "position"],
    fields: [
      "id",
      "paperId",
      "sectionId",
      "questionId",
      "position",
      "marks",
      "snapshot",
      "createdAt",
    ],
    hasInstitution: false,
    parentRelation: "paper",
    requiredRefs: [
      { field: "paperId", model: "paper" },
      { field: "questionId", model: "question" },
    ],
    optionalRefs: [{ field: "sectionId", model: "paperSection" }],
  },
  paperVersion: {
    key: "paperVersion",
    model: "PaperVersion",
    delegate: "paperVersion",
    orderField: "id",
    pk: ["id"],
    required: ["id", "paperId", "version", "snapshot"],
    fields: [
      "id",
      "paperId",
      "version",
      "snapshot",
      "reason",
      "createdById",
      "createdAt",
    ],
    hasInstitution: false,
    parentRelation: "paper",
    requiredRefs: [{ field: "paperId", model: "paper" }],
    userFields: ["createdById"],
  },
  paperTemplate: {
    key: "paperTemplate",
    model: "PaperTemplate",
    delegate: "paperTemplate",
    orderField: "id",
    pk: ["id"],
    required: ["id", "name", "paperType"],
    fields: [
      "id",
      "institutionId",
      "name",
      "paperType",
      "config",
      "isDefault",
      "createdAt",
      "updatedAt",
    ],
    hasInstitution: true,
  },
  role: {
    key: "role",
    model: "Role",
    delegate: "role",
    orderField: "id",
    pk: ["id"],
    required: ["id", "key", "name"],
    fields: [
      "id",
      "institutionId",
      "scope",
      "key",
      "name",
      "description",
      "isSystem",
      "createdAt",
      "updatedAt",
    ],
    hasInstitution: true,
    embed: "rolePermissions",
  },
  membership: {
    key: "membership",
    model: "Membership",
    delegate: "membership",
    orderField: "id",
    pk: ["id"],
    required: ["id", "userId", "institutionId"],
    fields: [
      "id",
      "userId",
      "institutionId",
      "roleId",
      "status",
      "title",
      "createdAt",
      "updatedAt",
    ],
    hasInstitution: true,
    optionalRefs: [{ field: "roleId", model: "role" }],
    userFields: ["userId"],
  },
  teachingAssignment: {
    key: "teachingAssignment",
    model: "TeachingAssignment",
    delegate: "teachingAssignment",
    orderField: "id",
    pk: ["id"],
    required: ["id", "membershipId", "classId", "subjectId"],
    fields: ["id", "membershipId", "classId", "subjectId", "createdAt"],
    hasInstitution: false,
    parentRelation: "membership",
    requiredRefs: [
      { field: "membershipId", model: "membership" },
      { field: "classId", model: "class" },
      { field: "subjectId", model: "subject" },
    ],
  },
  invitation: {
    key: "invitation",
    model: "Invitation",
    delegate: "invitation",
    orderField: "id",
    pk: ["id"],
    required: ["id", "institutionId", "email", "token", "expiresAt"],
    fields: [
      "id",
      "institutionId",
      "email",
      "roleId",
      "token",
      "invitedById",
      "expiresAt",
      "acceptedAt",
      "createdAt",
    ],
    hasInstitution: true,
    optionalRefs: [{ field: "roleId", model: "role" }],
    userFields: ["invitedById"],
  },
  institution: {
    key: "institution",
    model: "Institution",
    delegate: "institution",
    orderField: "id",
    pk: ["id"],
    required: ["id", "name"],
    fields: [
      "id",
      "name",
      "nameBn",
      "brandColor",
      "logoUrl",
      "address",
      "phone",
      "email",
      "website",
      "principalName",
      "timezone",
      "locale",
      "settings",
      "createdAt",
      "updatedAt",
    ],
    hasInstitution: false,
    neverDelete: true,
  },
  examType: {
    key: "examType",
    model: "ExamType",
    delegate: "examType",
    orderField: "id",
    pk: ["id"],
    required: ["id", "code", "name"],
    fields: ["id", "code", "name", "nameBn", "order", "isActive"],
    hasInstitution: false,
  },
  class: {
    key: "class",
    model: "Class",
    delegate: "class",
    orderField: "id",
    pk: ["id"],
    required: ["id", "name", "nameBn", "level"],
    fields: [
      "id",
      "name",
      "nameBn",
      "level",
      "isActive",
      "createdAt",
      "updatedAt",
      "curriculumClassId",
    ],
    hasInstitution: false,
  },
  subject: {
    key: "subject",
    model: "Subject",
    delegate: "subject",
    orderField: "id",
    pk: ["id"],
    required: ["id", "name", "nameBn", "code"],
    fields: ["id", "name", "nameBn", "code", "isActive", "createdAt", "updatedAt"],
    hasInstitution: false,
  },
  classSubject: {
    key: "classSubject",
    model: "ClassSubject",
    delegate: "classSubject",
    orderField: "id",
    pk: ["id"],
    required: ["id", "classId", "subjectId"],
    fields: ["id", "classId", "subjectId", "isActive", "createdAt"],
    hasInstitution: false,
    requiredRefs: [
      { field: "classId", model: "class" },
      { field: "subjectId", model: "subject" },
    ],
  },
  chapter: {
    key: "chapter",
    model: "Chapter",
    delegate: "chapter",
    orderField: "id",
    pk: ["id"],
    required: ["id", "classSubjectId", "title", "order"],
    fields: [
      "id",
      "classSubjectId",
      "title",
      "titleBn",
      "order",
      "createdAt",
      "updatedAt",
    ],
    hasInstitution: false,
    requiredRefs: [{ field: "classSubjectId", model: "classSubject" }],
  },
  lesson: {
    key: "lesson",
    model: "Lesson",
    delegate: "lesson",
    orderField: "id",
    pk: ["id"],
    required: ["id", "chapterId", "title", "order"],
    fields: ["id", "chapterId", "title", "titleBn", "order", "createdAt", "updatedAt"],
    hasInstitution: false,
    requiredRefs: [{ field: "chapterId", model: "chapter" }],
  },
  book: {
    key: "book",
    model: "Book",
    delegate: "book",
    orderField: "id",
    pk: ["id"],
    required: ["id", "classSubjectId", "title", "version", "order"],
    fields: [
      "id",
      "classSubjectId",
      "title",
      "titleBn",
      "version",
      "language",
      "status",
      "order",
      "isActive",
      "pageCount",
      "contentStartPage",
      "printedOffset",
      "publishedAt",
      "createdById",
      "createdAt",
      "updatedAt",
    ],
    hasInstitution: false,
    requiredRefs: [{ field: "classSubjectId", model: "classSubject" }],
    userFields: ["createdById"],
  },
  bookChapter: {
    key: "bookChapter",
    model: "BookChapter",
    delegate: "bookChapter",
    orderField: "id",
    pk: ["id"],
    required: ["id", "bookId", "title", "order"],
    fields: [
      "id",
      "bookId",
      "chapterId",
      "title",
      "titleBn",
      "order",
      "pageStart",
      "pageEnd",
      "tocPage",
      "createdAt",
      "updatedAt",
    ],
    hasInstitution: false,
    requiredRefs: [{ field: "bookId", model: "book" }],
    optionalRefs: [{ field: "chapterId", model: "chapter" }],
  },
  bookPage: {
    key: "bookPage",
    model: "BookPage",
    delegate: "bookPage",
    orderField: "id",
    pk: ["id"],
    required: ["id", "bookChapterId", "order", "html", "plainText"],
    fields: [
      "id",
      "bookChapterId",
      "order",
      "pageNumber",
      "pdfPage",
      "html",
      "plainText",
      "source",
      "createdAt",
      "updatedAt",
    ],
    hasInstitution: false,
    requiredRefs: [{ field: "bookChapterId", model: "bookChapter" }],
  },
  bookPageReport: {
    key: "bookPageReport",
    model: "BookPageReport",
    delegate: "bookPageReport",
    orderField: "id",
    pk: ["id"],
    required: ["id", "institutionId", "pageId", "reason", "snapshot"],
    fields: [
      "id",
      "institutionId",
      "pageId",
      "reporterId",
      "reason",
      "note",
      "status",
      "snapshot",
      "resolvedById",
      "resolvedAt",
      "createdAt",
      "updatedAt",
    ],
    hasInstitution: true,
    requiredRefs: [{ field: "pageId", model: "bookPage" }],
    userFields: ["reporterId", "resolvedById"],
  },
  plan: {
    key: "plan",
    model: "Plan",
    delegate: "plan",
    orderField: "id",
    pk: ["id"],
    required: ["id", "code", "name", "priceBdt"],
    fields: [
      "id",
      "code",
      "name",
      "description",
      "priceBdt",
      "durationDays",
      "trialDays",
      "maxQuestions",
      "maxPapers",
      "maxStaff",
      "features",
      "isActive",
      "createdAt",
      "updatedAt",
    ],
    hasInstitution: false,
    neverDelete: true,
  },
  platformSetting: {
    key: "platformSetting",
    model: "PlatformSetting",
    delegate: "platformSetting",
    orderField: "key",
    pk: ["key"],
    required: ["key", "value"],
    fields: ["key", "value", "updatedAt"],
    hasInstitution: false,
    neverDelete: true,
  },
};

export const CATEGORIES: readonly BackupCategorySpec[] = [
  {
    key: "questions",
    label: "Questions",
    description:
      "Your question library, including the images inside each question.",
    scope: "INSTITUTION",
    entity: "tenant",
    group: "content",
    models: ["media", "question"],
    dependsOn: [],
    defaultSelected: true,
  },
  {
    key: "exams",
    label: "Exams",
    description: "Exam schedules and the class-subject slots inside them.",
    scope: "INSTITUTION",
    entity: "tenant",
    group: "content",
    models: ["exam", "examSlot"],
    dependsOn: [],
    defaultSelected: true,
  },
  {
    key: "papers",
    label: "Question papers",
    description:
      "Papers with their sections, chosen questions and saved versions.",
    scope: "INSTITUTION",
    entity: "tenant",
    group: "content",
    models: ["paper", "paperSection", "paperItem", "paperVersion"],
    dependsOn: ["questions", "exams"],
    defaultSelected: true,
  },
  {
    key: "templates",
    label: "Paper templates",
    description: "Saved layouts for building a paper.",
    scope: "INSTITUTION",
    entity: "tenant",
    group: "content",
    models: ["paperTemplate"],
    dependsOn: [],
    defaultSelected: true,
  },
  {
    key: "staff",
    label: "Staff & roles",
    description:
      "Coaches, their roles and the permissions on each role. Accounts are matched by email.",
    scope: "INSTITUTION",
    entity: "tenant",
    group: "staff",
    models: ["role", "membership", "teachingAssignment", "invitation"],
    dependsOn: [],
    defaultSelected: true,
  },
  {
    key: "settings",
    label: "Institute profile & settings",
    description:
      "Name, logo, contact details, brand colour and the institute's settings.",
    scope: "INSTITUTION",
    entity: "tenant",
    group: "settings",
    models: ["institution"],
    dependsOn: [],
    defaultSelected: true,
  },
  {
    key: "bookReports",
    label: "Book reports",
    description: "Mistakes your team reported on textbook pages.",
    scope: "INSTITUTION",
    entity: "tenant",
    group: "content",
    models: ["bookPageReport"],
    dependsOn: [],
    defaultSelected: true,
  },
  {
    key: "taxonomy",
    label: "Taxonomy",
    description: "Classes, subjects, class-subject pairs, chapters, lessons and exam types.",
    scope: "PLATFORM",
    entity: "global",
    group: "global",
    models: ["class", "subject", "classSubject", "chapter", "lesson", "examType"],
    dependsOn: [],
    defaultSelected: true,
  },
  {
    key: "books",
    label: "Books",
    description: "Textbook records with every re-typeset page and its illustrations.",
    scope: "PLATFORM",
    entity: "global",
    group: "global",
    models: ["book", "bookChapter", "bookPage"],
    dependsOn: ["taxonomy"],
    defaultSelected: true,
  },
  {
    key: "globalQuestions",
    label: "Global question bank",
    description: "The platform's shared question bank and its images.",
    scope: "PLATFORM",
    entity: "global",
    group: "global",
    models: ["media", "question"],
    dependsOn: ["taxonomy"],
    defaultSelected: true,
  },
  {
    key: "plans",
    label: "Plans",
    description: "Subscription plans. Restoring updates them and never deletes any.",
    scope: "PLATFORM",
    entity: "global",
    group: "global",
    models: ["plan"],
    dependsOn: [],
    defaultSelected: true,
  },
  {
    key: "platformSettings",
    label: "Platform settings",
    description: "Global configuration values. Restoring updates them and never deletes any.",
    scope: "PLATFORM",
    entity: "global",
    group: "global",
    models: ["platformSetting"],
    dependsOn: [],
    defaultSelected: true,
  },
  {
    key: "institutions",
    label: "Institutions",
    description:
      "Every institute's profile, questions, exams, papers, templates, staff and book reports.",
    scope: "PLATFORM",
    entity: "tenant",
    group: "institutions",
    models: [
      "institution",
      "role",
      "membership",
      "teachingAssignment",
      "invitation",
      "media",
      "question",
      "exam",
      "examSlot",
      "paper",
      "paperSection",
      "paperItem",
      "paperVersion",
      "paperTemplate",
      "bookPageReport",
    ],
    dependsOn: ["taxonomy", "books"],
    defaultSelected: false,
  },
];

const BY_KEY = new Map(CATEGORIES.map((category) => [category.key, category]));

export function categorySpec(key: BackupCategoryKey) {
  const spec = BY_KEY.get(key);
  if (!spec) throw new Error(`Unknown backup category: ${key}`);
  return spec;
}

export function isCategoryKey(value: string): value is BackupCategoryKey {
  return BY_KEY.has(value as BackupCategoryKey);
}

export function categoriesForScope(scope: TransferTarget["scope"]) {
  return CATEGORIES.filter((category) => category.scope === scope);
}

/** Adds the categories a selection depends on, transitively. */
export function expandSelection(
  scope: TransferTarget["scope"],
  keys: readonly BackupCategoryKey[],
): BackupCategoryKey[] {
  const allowed = new Set(categoriesForScope(scope).map((category) => category.key));
  const picked: BackupCategoryKey[] = [];
  const queue = keys.filter((key) => allowed.has(key));

  while (queue.length > 0) {
    const key = queue.shift() as BackupCategoryKey;
    if (picked.includes(key)) continue;
    picked.push(key);
    for (const dependency of categorySpec(key).dependsOn) {
      if (!picked.includes(dependency)) queue.push(dependency);
    }
  }

  return sortCategories(picked);
}

/** Registry order — parents before children. */
export function sortCategories(
  keys: readonly BackupCategoryKey[],
): BackupCategoryKey[] {
  const order = new Map(CATEGORIES.map((category, index) => [category.key, index]));
  return [...keys].sort(
    (left, right) => (order.get(left) ?? 0) - (order.get(right) ?? 0),
  );
}

export type PlannedModel = {
  category: BackupCategoryKey;
  model: BackupModelKey;
};

export function writePlan(
  scope: TransferTarget["scope"],
  keys: readonly BackupCategoryKey[],
): PlannedModel[] {
  const selected = new Set(expandSelection(scope, keys));
  return CATEGORIES.filter((category) => selected.has(category.key)).flatMap(
    (category) =>
      category.models.map((model) => ({ category: category.key, model })),
  );
}

/** The write plan reversed: children before parents, later categories first. */
export function deletePlan(
  scope: TransferTarget["scope"],
  keys: readonly BackupCategoryKey[],
): PlannedModel[] {
  return [...writePlan(scope, keys)].reverse();
}

const TENANT_SCOPED = new Set<BackupModelKey>([
  "question",
  "media",
  "exam",
  "paper",
  "paperTemplate",
  "role",
  "membership",
  "invitation",
  "bookPageReport",
]);

export function isTenantScoped(model: BackupModelKey) {
  return TENANT_SCOPED.has(model);
}

/**
 * The `where` that selects the rows a category owns for a restore target.
 * Institution files are pinned to one tenant; a platform backup of
 * `institutions` covers every tenant and nothing global.
 */
export function scopeWhere(
  model: BackupModelKey,
  category: BackupCategoryKey,
  target: TransferTarget,
): Row {
  const spec = MODELS[model];

  if (model === "institution") {
    return target.scope === "PLATFORM" ? {} : { id: target.institutionId };
  }

  if (!spec.hasInstitution) {
    // A child table with no institutionId is only safe to touch through its parent.
    if (spec.parentRelation && target.scope === "INSTITUTION") {
      return { [spec.parentRelation]: { institutionId: target.institutionId } };
    }
    return {};
  }

  if (categorySpec(category).entity === "global") {
    return { institutionId: null };
  }

  if (target.scope === "PLATFORM") {
    return { institutionId: { not: null } };
  }

  return { institutionId: target.institutionId };
}

/**
 * The scope an incoming reference may point at. Roles are the exception: system
 * roles live above every institute (`institutionId` is null), so a membership
 * may legitimately point at one — it just may not point at another institute's.
 */
export function refScopeWhere(
  model: BackupModelKey,
  category: BackupCategoryKey,
  target: TransferTarget,
): Row {
  if (model === "role") {
    return target.scope === "INSTITUTION"
      ? {
          OR: [
            { institutionId: target.institutionId },
            { isSystem: true, scope: "INSTITUTION" },
          ],
        }
      : { OR: [{ institutionId: { not: null } }, { isSystem: true }] };
  }
  return scopeWhere(model, category, target);
}
