"use server";

import type { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { getT } from "@/i18n/server";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import {
  isPrimaryLevel,
  sectionMarks,
  type GroupItem,
  type GroupPayload,
} from "@/lib/group-kinds";
import { PERMISSIONS, permissionScope, type PermissionKey } from "@/lib/permissions";
import { clampItemMarks } from "@/lib/paper-utils";
import { questionCapacity } from "@/lib/quota";
import {
  buildSearchText,
  MAX_GROUP_ITEMS,
  MAX_SECTION_ITEMS,
  normalizeForCompare,
  parseQuestionPayload,
} from "@/lib/questions";
import { buildFingerprint } from "@/lib/question-fingerprint";
import { loadSectionTypes } from "@/lib/section-types";
import { requireMasterAccess } from "@/lib/session";
import { requireWriteAccess } from "@/lib/subscription-access";
import {
  chaptersBelongTo,
  curriculumClassIds,
  resolveClassSubjectForWrite,
} from "@/lib/taxonomy-alias";
import { can, getTenantContext, type TenantContext } from "@/lib/tenant";

export type PrimarySectionScope = "master" | "institution";

export type PrimarySectionRow = {
  id: string;
  status: "DRAFT" | "PUBLISHED" | "ARCHIVED";
  marks: number;
  updatedAt: string;
  payload: GroupPayload;
};

export type PrimarySectionResult =
  | { ok: true; section: PrimarySectionRow }
  | { ok: false; error: string };

export type PrimarySectionListResult =
  | { ok: true; sections: PrimarySectionRow[] }
  | { ok: false; error: string };

export type SavePrimarySectionInput = {
  scope: PrimarySectionScope;
  sectionId?: string | null;
  classId: string;
  classSubjectId: string;
  sectionTypeId: string;
  items: GroupItem[];
  /** Adds these items to the section that already exists for this type. */
  append?: boolean;
  /** Master only: goes live immediately when Published. */
  status?: "DRAFT" | "PUBLISHED" | null;
};

type Writer =
  | { ok: true; institutionId: string | null; userId: string; tenant: TenantContext | null }
  | { ok: false; error: string };

async function openWriter(
  scope: PrimarySectionScope,
  permission: PermissionKey,
): Promise<Writer> {
  const t = await getT();
  if (scope === "master") {
    const session = await requireMasterAccess(permission);
    return { ok: true, institutionId: null, userId: session.user.id, tenant: null };
  }
  const tenant = await getTenantContext();
  if (!tenant) {
    return { ok: false, error: t("Your session expired. Sign in again.") };
  }
  const write = await requireWriteAccess(tenant.institution.id);
  if (!write.ok) return { ok: false, error: t.text(write.error) };
  if (!can(tenant, permission)) {
    return {
      ok: false,
      error:
        permission === PERMISSIONS.questionDelete
          ? t("You do not have permission to delete questions.")
          : permission === PERMISSIONS.questionUpdate
            ? t("You do not have permission to edit questions.")
            : t("You do not have permission to create questions."),
    };
  }
  return {
    ok: true,
    institutionId: tenant.institution.id,
    userId: tenant.user.id,
    tenant,
  };
}

async function classLevel(classId: string) {
  const classroom = await db.class.findUnique({
    where: { id: classId },
    select: { level: true },
  });
  return classroom?.level ?? null;
}

type SectionRow = {
  id: string;
  status: string;
  marks: number | null;
  updatedAt: Date;
  payload: Prisma.JsonValue;
};

function toRow(row: SectionRow): PrimarySectionRow | null {
  const payload = parseQuestionPayload(row.payload);
  if (!payload || !("groupKind" in payload)) return null;
  return {
    id: row.id,
    status: row.status as PrimarySectionRow["status"],
    marks: row.marks ?? 0,
    updatedAt: row.updatedAt.toISOString(),
    payload: payload as GroupPayload,
  };
}

function itemKey(item: GroupItem) {
  return `${normalizeForCompare(item.prompt)}|${normalizeForCompare(item.answer ?? "")}`;
}

/** Every item of every saved copy of one section type, oldest first, without repeats. */
function mergedItems(
  sections: { updatedAt: Date; payload: GroupPayload }[],
): GroupItem[] {
  const indexByKey = new Map<string, number>();
  const items: GroupItem[] = [];
  const ordered = [...sections].sort(
    (a, b) => a.updatedAt.getTime() - b.updatedAt.getTime(),
  );
  for (const section of ordered) {
    for (const item of section.payload.items) {
      const key = itemKey(item);
      const existingIdx = indexByKey.get(key);
      if (existingIdx !== undefined) {
        const hasImages =
          Boolean(item.imageUrls?.length) || Boolean(item.imageUrl);
        if (hasImages || item.verticalMath || item.writingGrid) {
          items[existingIdx] = {
            ...items[existingIdx],
            ...(item.imageUrl ? { imageUrl: item.imageUrl } : {}),
            ...(item.imageUrls?.length ? { imageUrls: item.imageUrls } : {}),
            ...(item.verticalMath ? { verticalMath: item.verticalMath } : {}),
            ...(item.writingGrid ? { writingGrid: item.writingGrid } : {}),
          };
        }
        continue;
      }
      indexByKey.set(key, items.length);
      items.push(item);
    }
  }
  return items;
}

/** One row per section type: the published copy (or the newest) plus all their items. */
function mergeRows(
  entries: { row: SectionRow; section: PrimarySectionRow }[],
  perItemByKind: Map<string, number>,
): PrimarySectionRow {
  const canonical =
    entries.find((entry) => entry.section.status === "PUBLISHED") ?? entries[0];
  const kind = canonical.section.payload.groupKind;
  const perItemMarks =
    perItemByKind.get(kind) ?? canonical.section.payload.perItemMarks;
  const payload: GroupPayload = {
    ...canonical.section.payload,
    items: mergedItems(
      entries.map((entry) => ({
        updatedAt: entry.row.updatedAt,
        payload: entry.section.payload,
      })),
    ),
    perItemMarks,
    choose: null,
  };
  return {
    ...canonical.section,
    marks: sectionMarks(payload),
    payload,
  };
}

function refresh() {
  revalidatePath("/master", "layout");
  revalidatePath("/add");
  revalidatePath("/library");
  revalidatePath("/papers");
}

export async function savePrimarySection(
  input: SavePrimarySectionInput,
): Promise<PrimarySectionResult> {
  const t = await getT();
  const update = Boolean(input.sectionId);
  const writer = await openWriter(
    input.scope,
    update ? PERMISSIONS.questionUpdate : PERMISSIONS.questionCreate,
  );
  if (!writer.ok) return writer;

  const level = await classLevel(input.classId);
  if (!isPrimaryLevel(level) || level === null) {
    return { ok: false, error: t("Primary sections are only for classes 1 to 5.") };
  }

  const link = await resolveClassSubjectForWrite(input.classId, input.classSubjectId);
  if (!link.ok) return { ok: false, error: t.text(link.error) };

  const chapterIds = input.items.flatMap((item) =>
    item.chapterId ? [item.chapterId] : [],
  );
  if (!(await chaptersBelongTo(chapterIds, link.link.id))) {
    return {
      ok: false,
      error: t("One of the chosen chapters does not belong to the chosen subject."),
    };
  }

  const sectionType =
    (await loadSectionTypes()).find(
      (entry) =>
        entry.id === input.sectionTypeId || entry.key === input.sectionTypeId,
    ) ?? null;
  const mapped = sectionType?.targets.some(
    (target) =>
      target.classId === link.link.classId &&
      target.subjectId === link.link.subjectId,
  );
  if (!sectionType || !mapped || (!update && !sectionType.isActive)) {
    return {
      ok: false,
      error: t("That section type is not offered for this class and subject."),
    };
  }

  // One section per type: savings fold into the existing copy of that type.
  const classIds = await curriculumClassIds(link.link.classId);
  const siblings = await db.question.findMany({
    where: {
      type: "GROUP",
      institutionId: writer.institutionId,
      classId: { in: classIds },
      subjectId: link.link.subjectId,
      groupKind: sectionType.key,
      deletedAt: null,
      unlisted: false,
      status: { in: ["DRAFT", "PUBLISHED"] },
    },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      status: true,
      marks: true,
      createdById: true,
      updatedAt: true,
      groupKind: true,
      payload: true,
    },
  });

  // Adding from a section-type card starts with an empty list, so the items the
  // bank already holds are read back and the new rows are appended to them.
  const items = input.append
    ? mergedItems(
        siblings.flatMap((row) => {
          const section = toRow(row);
          return section
            ? [{ updatedAt: row.updatedAt, payload: section.payload }]
            : [];
        }),
      )
    : [];
  if (input.append) {
    const existing = items.length;
    const seen = new Set(items.map(itemKey));
    for (const item of input.items) {
      const key = itemKey(item);
      if (seen.has(key)) continue;
      seen.add(key);
      items.push(item);
    }
    if (existing > 0 && items.length === existing) {
      return { ok: false, error: t("Those items are already in this section.") };
    }
  } else {
    items.push(...input.items);
  }

  if (items.length > MAX_SECTION_ITEMS) {
    return {
      ok: false,
      error: t("A section can hold at most {limit} items.", {
        limit: MAX_SECTION_ITEMS,
      }),
    };
  }

  // Long sections are stored as several rows of at most 100 items each.
  const chunks: {
    payload: GroupPayload;
    marks: number;
    fingerprint: string;
    searchText: string;
    serialized: Prisma.InputJsonValue;
  }[] = [];
  for (let index = 0; index < items.length; index += MAX_GROUP_ITEMS) {
    const payload = parseQuestionPayload({
      groupKind: sectionType.key,
      items: items.slice(index, index + MAX_GROUP_ITEMS),
      perItemMarks: sectionType.perItemMarks,
      choose: null,
      shape: sectionType.shape,
      label: sectionType.label,
      labelBn: sectionType.labelBn,
      defaultInstruction: sectionType.instruction,
      defaultInstructionBn: sectionType.instructionBn,
    });
    if (!payload || !("groupKind" in payload)) {
      return { ok: false, error: t("Add at least one item before saving.") };
    }
    const fingerprint = buildFingerprint("GROUP", payload);
    if (!fingerprint) {
      return { ok: false, error: t("Add at least one item before saving.") };
    }
    chunks.push({
      payload,
      marks: clampItemMarks(sectionMarks(payload)),
      fingerprint,
      searchText: buildSearchText("GROUP", payload),
      serialized: payload as unknown as Prisma.InputJsonValue,
    });
  }
  if (chunks.length === 0) {
    return { ok: false, error: t("Add at least one item before saving.") };
  }

  const current = input.sectionId
    ? await db.question.findFirst({
        where: {
          id: input.sectionId,
          type: "GROUP",
          institutionId: writer.institutionId,
          deletedAt: null,
        },
        select: {
          id: true,
          createdById: true,
          status: true,
          groupKind: true,
        },
      })
    : siblings.find((row) => row.status === "PUBLISHED") ?? siblings[0] ?? null;

  if (input.sectionId && !current) {
    return { ok: false, error: t("That section is no longer available.") };
  }
  if (current && current.groupKind && current.groupKind !== sectionType.key) {
    return { ok: false, error: t("That section is not available for this section type.") };
  }
  if (
    current &&
    input.scope === "institution" &&
    writer.tenant &&
    permissionScope(
      writer.tenant.membership?.permissions,
      PERMISSIONS.questionUpdate,
    ) !== "ALL" &&
    current.createdById !== writer.userId
  ) {
    return { ok: false, error: t("You can only edit sections you created.") };
  }

  const ownOnly =
    input.scope === "institution" &&
    writer.tenant &&
    permissionScope(
      writer.tenant.membership?.permissions,
      PERMISSIONS.questionUpdate,
    ) !== "ALL";
  const staleIds = current
    ? siblings
        .filter((row) => row.id !== current.id)
        .filter((row) => !ownOnly || row.createdById === writer.userId)
        .map((row) => row.id)
    : [];
  // The rows this save replaces do not count as duplicates of it.
  const replacedIds = current ? [current.id, ...staleIds] : [];

  const duplicate = await db.question.findFirst({
    where: {
      type: "GROUP",
      groupKind: sectionType.key,
      classSubjectId: link.link.id,
      institutionId: writer.institutionId,
      fingerprint: { in: chunks.map((chunk) => chunk.fingerprint) },
      deletedAt: null,
      ...(replacedIds.length > 0 ? { id: { notIn: replacedIds } } : {}),
    },
    select: { id: true },
  });
  if (duplicate) {
    return {
      ok: false,
      error: t("A section with the same items already exists for this class and subject."),
    };
  }

  const [first, ...rest] = chunks;

  if (current) {
    const nextStatus =
      input.scope === "master" && input.status ? input.status : current.status;

    const updated = await db.$transaction(async (tx) => {
      const saved = await tx.question.update({
        where: { id: current.id },
        data: {
          classId: link.link.classId,
          subjectId: link.link.subjectId,
          classSubjectId: link.link.id,
          marks: first.marks,
          payload: first.serialized,
          groupKind: sectionType.key,
          searchText: first.searchText,
          fingerprint: first.fingerprint,
          status: nextStatus,
        },
        select: {
          id: true,
          status: true,
          marks: true,
          updatedAt: true,
          payload: true,
        },
      });
      for (const chunk of rest) {
        await tx.question.create({
          data: {
            institutionId: writer.institutionId,
            classId: link.link.classId,
            subjectId: link.link.subjectId,
            classSubjectId: link.link.id,
            type: "GROUP",
            status: nextStatus,
            language: "BN",
            marks: chunk.marks,
            payload: chunk.serialized,
            groupKind: sectionType.key,
            searchText: chunk.searchText,
            fingerprint: chunk.fingerprint,
            source: "Primary bank",
            createdById: current.createdById ?? writer.userId,
            unlisted: false,
          },
        });
      }
      if (staleIds.length > 0) {
        await tx.question.updateMany({
          where: { id: { in: staleIds } },
          data: { deletedAt: new Date(), status: "ARCHIVED" },
        });
      }
      return saved;
    });

    await recordAudit({
      action: "question.updated",
      entityType: "Question",
      entityId: updated.id,
      institutionId: writer.institutionId ?? undefined,
      actorId: writer.userId,
      metadata: {
        surface: "primary-bank",
        groupKind: sectionType.key,
        merged: staleIds.length,
        rows: chunks.length,
      },
    });
    refresh();
    const row = toRow(updated);
    if (!row) return { ok: false, error: t("That section could not be read.") };
    return { ok: true, section: row };
  }

  if (input.scope === "institution" && writer.institutionId) {
    const capacity = await questionCapacity(writer.institutionId, chunks.length);
    if (!capacity.ok) {
      return {
        ok: false,
        error: t(
          "Your plan allows {limit} questions and all of them are in use. Free space before saving a section.",
          { limit: capacity.limit ?? 0 },
        ),
      };
    }
  }

  const status =
    input.scope === "master"
      ? input.status === "PUBLISHED"
        ? "PUBLISHED"
        : "DRAFT"
      : "PUBLISHED";

  const created = await db.$transaction(async (tx) => {
    const saved = await tx.question.create({
      data: {
        institutionId: writer.institutionId,
        classId: link.link.classId,
        subjectId: link.link.subjectId,
        classSubjectId: link.link.id,
        type: "GROUP",
        status,
        language: "BN",
        marks: first.marks,
        payload: first.serialized,
        groupKind: sectionType.key,
        searchText: first.searchText,
        fingerprint: first.fingerprint,
        source: "Primary bank",
        createdById: writer.userId,
        unlisted: false,
      },
      select: { id: true, status: true, marks: true, updatedAt: true, payload: true },
    });
    for (const chunk of rest) {
      await tx.question.create({
        data: {
          institutionId: writer.institutionId,
          classId: link.link.classId,
          subjectId: link.link.subjectId,
          classSubjectId: link.link.id,
          type: "GROUP",
          status,
          language: "BN",
          marks: chunk.marks,
          payload: chunk.serialized,
          groupKind: sectionType.key,
          searchText: chunk.searchText,
          fingerprint: chunk.fingerprint,
          source: "Primary bank",
          createdById: writer.userId,
          unlisted: false,
        },
      });
    }
    return saved;
  });

  await recordAudit({
    action: "question.created",
    entityType: "Question",
    entityId: created.id,
    institutionId: writer.institutionId ?? undefined,
    actorId: writer.userId,
    metadata: {
      surface: "primary-bank",
      groupKind: sectionType.key,
      status,
      rows: chunks.length,
    },
  });
  refresh();
  const row = toRow(created);
  if (!row) return { ok: false, error: t("That section could not be read.") };
  return { ok: true, section: row };
}

export async function listPrimarySections(input: {
  scope: PrimarySectionScope;
  classId: string;
  subjectId: string;
}): Promise<PrimarySectionListResult> {
  const t = await getT();
  let institutionId: string | null = null;
  if (input.scope === "master") {
    await requireMasterAccess(PERMISSIONS.questionView);
  } else {
    const tenant = await getTenantContext();
    if (!tenant) {
      return { ok: false, error: t("Your session expired. Sign in again.") };
    }
    if (!can(tenant, PERMISSIONS.questionView) && !can(tenant, PERMISSIONS.questionCreate)) {
      return { ok: false, error: t("You do not have permission to view questions.") };
    }
    institutionId = tenant.institution.id;
  }

  const classIds = await curriculumClassIds(input.classId);
  const rows = await db.question.findMany({
    where: {
      type: "GROUP",
      institutionId,
      classId: { in: classIds },
      subjectId: input.subjectId,
      deletedAt: null,
      unlisted: false,
      status: { in: ["DRAFT", "PUBLISHED"] },
    },
    orderBy: { updatedAt: "desc" },
    select: { id: true, status: true, marks: true, updatedAt: true, payload: true },
  });

  const parsed = rows.flatMap((row) => {
    const section = toRow(row);
    return section ? [{ row, section }] : [];
  });
  const perItemByKind = new Map(
    (await loadSectionTypes()).map((type) => [type.key, type.perItemMarks]),
  );
  const byKind = new Map<string, typeof parsed>();
  for (const entry of parsed) {
    const kind = entry.section.payload.groupKind;
    const group = byKind.get(kind) ?? [];
    group.push(entry);
    byKind.set(kind, group);
  }

  return {
    ok: true,
    sections: Array.from(byKind.values()).map((group) =>
      mergeRows(group, perItemByKind),
    ),
  };
}

export async function deletePrimarySection(input: {
  scope: PrimarySectionScope;
  id: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const t = await getT();
  const writer = await openWriter(input.scope, PERMISSIONS.questionDelete);
  if (!writer.ok) return writer;
  const current = await db.question.findFirst({
    where: {
      id: input.id,
      type: "GROUP",
      institutionId: writer.institutionId,
      deletedAt: null,
    },
    select: {
      id: true,
      createdById: true,
      groupKind: true,
      institutionId: true,
      classId: true,
      subjectId: true,
    },
  });
  if (!current) return { ok: false, error: t("That section is no longer available.") };
  if (
    input.scope === "institution" &&
    writer.tenant &&
    permissionScope(
      writer.tenant.membership?.permissions,
      PERMISSIONS.questionDelete,
    ) !== "ALL" &&
    current.createdById !== writer.userId
  ) {
    return { ok: false, error: t("You can only delete sections you created.") };
  }

  // The bank shows one row per type, so delete every live copy behind it.
  const classIds = await curriculumClassIds(current.classId);
  const siblings = await db.question.findMany({
    where: {
      type: "GROUP",
      institutionId: writer.institutionId,
      classId: { in: classIds },
      subjectId: current.subjectId,
      groupKind: current.groupKind,
      deletedAt: null,
      unlisted: false,
    },
    select: { id: true, createdById: true },
  });
  const ownOnly =
    input.scope === "institution" &&
    writer.tenant &&
    permissionScope(
      writer.tenant.membership?.permissions,
      PERMISSIONS.questionDelete,
    ) !== "ALL";
  const ids = siblings
    .filter((row) => !ownOnly || row.createdById === writer.userId)
    .map((row) => row.id);

  await db.question.updateMany({
    where: { id: { in: ids.length > 0 ? ids : [current.id] } },
    data: { deletedAt: new Date(), status: "ARCHIVED" },
  });
  await recordAudit({
    action: "question.deleted",
    entityType: "Question",
    entityId: current.id,
    institutionId: current.institutionId ?? undefined,
    actorId: writer.userId,
    metadata: { surface: "primary-bank", groupKind: current.groupKind },
  });
  refresh();
  return { ok: true };
}

export async function setPrimarySectionStatus(input: {
  id: string;
  status: "DRAFT" | "PUBLISHED";
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const t = await getT();
  const session = await requireMasterAccess(PERMISSIONS.questionPublish);
  const current = await db.question.findFirst({
    where: {
      id: input.id,
      type: "GROUP",
      institutionId: null,
      deletedAt: null,
    },
    select: { id: true, groupKind: true },
  });
  if (!current) return { ok: false, error: t("That section is no longer available.") };

  await db.question.update({
    where: { id: current.id },
    data: { status: input.status },
  });
  await recordAudit({
    action: input.status === "PUBLISHED" ? "question.published" : "question.unpublished",
    entityType: "Question",
    entityId: current.id,
    actorId: session.user.id,
    metadata: { surface: "primary-bank", groupKind: current.groupKind },
  });
  refresh();
  return { ok: true };
}

export async function loadPrimarySection(input: {
  scope: PrimarySectionScope;
  id: string;
}): Promise<
  | {
      ok: true;
      section: PrimarySectionRow & { classId: string; subjectId: string; classSubjectId: string };
    }
  | { ok: false; error: string }
> {
  const t = await getT();
  let institutionId: string | null = null;
  if (input.scope === "master") {
    await requireMasterAccess(PERMISSIONS.questionView);
  } else {
    const tenant = await getTenantContext();
    if (!tenant) {
      return { ok: false, error: t("Your session expired. Sign in again.") };
    }
    if (!can(tenant, PERMISSIONS.questionView) && !can(tenant, PERMISSIONS.questionCreate)) {
      return { ok: false, error: t("You do not have permission to view questions.") };
    }
    institutionId = tenant.institution.id;
  }

  const row = await db.question.findFirst({
    where: {
      id: input.id,
      type: "GROUP",
      institutionId,
      deletedAt: null,
    },
    select: {
      id: true,
      status: true,
      marks: true,
      updatedAt: true,
      payload: true,
      classId: true,
      subjectId: true,
      classSubjectId: true,
    },
  });
  if (!row) return { ok: false, error: t("That section is no longer available.") };
  const parsed = toRow(row);
  if (!parsed) return { ok: false, error: t("That section could not be read.") };

  const classIds = await curriculumClassIds(row.classId);
  const siblings = await db.question.findMany({
    where: {
      type: "GROUP",
      institutionId,
      classId: { in: classIds },
      subjectId: row.subjectId,
      groupKind: parsed.payload.groupKind,
      deletedAt: null,
      unlisted: false,
      status: { in: ["DRAFT", "PUBLISHED"] },
    },
    orderBy: { updatedAt: "desc" },
    select: { id: true, status: true, marks: true, updatedAt: true, payload: true },
  });
  const entries = siblings.flatMap((sibling) => {
    const section = toRow(sibling);
    return section ? [{ row: sibling, section }] : [];
  });
  if (!entries.some((entry) => entry.section.id === parsed.id)) {
    entries.unshift({ row, section: parsed });
  }
  const perItemByKind = new Map(
    (await loadSectionTypes()).map((type) => [type.key, type.perItemMarks]),
  );
  const merged =
    entries.length > 1 ? mergeRows(entries, perItemByKind) : parsed;

  return {
    ok: true,
    section: {
      ...merged,
      classId: row.classId,
      subjectId: row.subjectId,
      classSubjectId: row.classSubjectId,
    },
  };
}
