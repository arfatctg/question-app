import { createHash } from "node:crypto";
import { readFile, rm } from "node:fs/promises";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  deleteBackupJob,
  runBackupStep,
  startBackupJob,
  type JobSnapshot,
} from "@/lib/backup/exporter";
import { expandSelection } from "@/lib/backup/categories";
import { BACKUP_FORMAT, BACKUP_VERSION, serializeLine } from "@/lib/backup/format";
import { removeBackupDir, resolveBackupPath } from "@/lib/backup/reader";
import {
  deleteRestoreJob,
  ingestBackup,
  newRestoreId,
  runRestoreStep,
  startRestoreJob,
} from "@/lib/backup/restorer";
import type {
  BackupCategoryKey,
  BackupHeader,
  BackupModelKey,
  EndLine,
  Row,
  TransferScope,
} from "@/lib/backup/types";
import { db } from "@/lib/db";

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

const state: {
  institutionId: string;
  adminUserId: string;
  adminRoleId: string;
  adminMembershipId: string;
  teacherUserId: string;
  teacherMembershipId: string;
  customRoleId: string;
  permissionId: string;
  classId: string;
  subjectId: string;
  classSubjectId: string;
  q1: string;
  q2: string;
  examId: string;
  slotId: string;
  paperId: string;
  sectionId: string;
  item1: string;
  item2: string;
  templateId: string;
} = {} as never;

/** Runs a backup job to a terminal status; returns the last snapshot. */
async function drainBackup(jobId: string) {
  let snapshot: JobSnapshot = await runBackupStep(jobId);
  for (let step = 0; step < 300 && !isTerminal(snapshot); step += 1) {
    snapshot = await runBackupStep(jobId);
  }
  return snapshot;
}

async function drainRestore(jobId: string) {
  let snapshot: JobSnapshot = await runRestoreStep(jobId);
  for (let step = 0; step < 300 && !isTerminal(snapshot); step += 1) {
    snapshot = await runRestoreStep(jobId);
  }
  return snapshot;
}

function isTerminal(snapshot: JobSnapshot) {
  return (
    snapshot.status === "SUCCEEDED" ||
    snapshot.status === "FAILED" ||
    snapshot.status === "CANCELLED"
  );
}

function streamOf(text: string) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

/** Mirrors the upload route: ingest the file, then create the RESTORE job. */
async function uploadText(
  text: string,
  scope: TransferScope,
  institutionId: string | null,
) {
  const jobId = newRestoreId();
  const result = await ingestBackup({ jobId, scope, institutionId, body: streamOf(text) });
  if (!result.ok) return result;

  const { manifest } = result;
  await db.dataTransferJob.create({
    data: {
      id: jobId,
      kind: "RESTORE",
      status: "QUEUED",
      scope,
      institutionId,
      categories: manifest.categories,
      phase: "prepare",
      totalSteps: 0,
      doneSteps: 0,
      rowCounts: manifest.counts,
      fileName: "test.qab.jsonl",
      fileSize: manifest.sizeBytes,
      actorId: scope === "PLATFORM" ? null : state.adminUserId,
      meta: {
        manifest,
        warnings: manifest.warnings,
        written: {},
        skipped: 0,
        acknowledged: false,
      },
    },
  });

  return { ok: true as const, jobId, manifest };
}

async function uploadArchive(archiveKey: string, institutionId: string) {
  const text = await readFile(resolveBackupPath(archiveKey), "utf8");
  return uploadText(text, "INSTITUTION", institutionId);
}

/** Uploads and starts a restore; returns the drained snapshot. */
async function restoreArchive(archiveKey: string, categories: BackupCategoryKey[]) {
  const uploaded = await uploadArchive(archiveKey, state.institutionId);
  expect(uploaded.ok).toBe(true);
  if (!uploaded.ok) throw new Error(uploaded.error);

  const started = await startRestoreJob({
    jobId: uploaded.jobId,
    categories,
    actorId: state.adminUserId,
  });
  expect(started.ok, started.ok ? "" : started.error).toBe(true);
  if (!started.ok) throw new Error(started.error);

  return drainRestore(started.id);
}

async function institutionQuestionIds() {
  const rows = await db.question.findMany({
    where: { institutionId: state.institutionId },
    select: { id: true },
    orderBy: { id: "asc" },
  });
  return rows.map((row) => row.id).sort();
}

async function institutionPaperItems() {
  return db.paperItem.count({ where: { paper: { institutionId: state.institutionId } } });
}

async function institutionPaperSections() {
  return db.paperSection.count({ where: { paper: { institutionId: state.institutionId } } });
}

async function institutionExamSlots() {
  return db.examSlot.count({ where: { exam: { institutionId: state.institutionId } } });
}

let archiveKey = "";

beforeAll(async () => {
  const schoolAdminRole = await db.role.findFirstOrThrow({
    where: { key: "school_admin", institutionId: null },
    select: { id: true },
  });
  const permission = await db.permission.upsert({
    where: { key: `m20.test.${suffix}` },
    update: {},
    create: { key: `m20.test.${suffix}`, name: "M20 Test", group: "test" },
    select: { id: true },
  });
  state.permissionId = permission.id;
  state.adminRoleId = schoolAdminRole.id;

  const institution = await db.institution.create({
    data: {
      name: `M20 Backup ${suffix}`,
      slug: `m20-backup-${suffix}`,
      code: `M20-${suffix}`,
      type: "SCHOOL",
    },
    select: { id: true },
  });
  state.institutionId = institution.id;

  const [admin, teacher] = await Promise.all([
    db.user.create({
      data: { name: "M20 Admin", email: `m20-admin-${suffix}@example.com` },
      select: { id: true },
    }),
    db.user.create({
      data: { name: "M20 Teacher", email: `m20-teacher-${suffix}@example.com` },
      select: { id: true },
    }),
  ]);
  state.adminUserId = admin.id;
  state.teacherUserId = teacher.id;

  const customRole = await db.role.create({
    data: {
      institutionId: state.institutionId,
      key: `exam_maker_${suffix}`,
      name: "Exam Maker",
      isSystem: false,
      permissions: { create: { permissionId: state.permissionId, scope: "ALL" } },
    },
    select: { id: true },
  });
  state.customRoleId = customRole.id;

  const [adminMembership, teacherMembership] = await Promise.all([
    db.membership.create({
      data: {
        userId: state.adminUserId,
        institutionId: state.institutionId,
        roleId: state.adminRoleId,
      },
      select: { id: true },
    }),
    db.membership.create({
      data: {
        userId: state.teacherUserId,
        institutionId: state.institutionId,
        roleId: state.customRoleId,
      },
      select: { id: true },
    }),
  ]);
  state.adminMembershipId = adminMembership.id;
  state.teacherMembershipId = teacherMembership.id;

  const [klass, subject] = await Promise.all([
    db.class.create({
      data: {
        name: `M20 Class ${suffix}`,
        nameBn: `M20 ক্লাস ${suffix}`,
        level: 900 + Math.floor(Math.random() * 90),
      },
      select: { id: true },
    }),
    db.subject.create({
      data: {
        name: `M20 Subject ${suffix}`,
        nameBn: `M20 বিষয় ${suffix}`,
        code: `M20-${suffix}`,
      },
      select: { id: true },
    }),
  ]);
  state.classId = klass.id;
  state.subjectId = subject.id;

  const classSubject = await db.classSubject.create({
    data: { classId: state.classId, subjectId: state.subjectId },
    select: { id: true },
  });
  state.classSubjectId = classSubject.id;

  const payload = (stem: string) => ({
    stem,
    options: { A: "1", B: "2", C: "3", D: "4" },
    answer: "B",
  });

  const [q1, q2] = await Promise.all([
    db.question.create({
      data: {
        institutionId: state.institutionId,
        classId: state.classId,
        subjectId: state.subjectId,
        classSubjectId: state.classSubjectId,
        type: "MCQ",
        payload: payload("One plus one?"),
        createdById: state.adminUserId,
      },
      select: { id: true },
    }),
    db.question.create({
      data: {
        institutionId: state.institutionId,
        classId: state.classId,
        subjectId: state.subjectId,
        classSubjectId: state.classSubjectId,
        type: "MCQ",
        payload: payload("Two plus two?"),
        createdById: state.adminUserId,
      },
      select: { id: true },
    }),
  ]);
  state.q1 = q1.id;
  state.q2 = q2.id;

  const exam = await db.exam.create({
    data: {
      institutionId: state.institutionId,
      name: `M20 Half Yearly ${suffix}`,
      createdById: state.adminUserId,
    },
    select: { id: true },
  });
  state.examId = exam.id;

  const slot = await db.examSlot.create({
    data: {
      examId: state.examId,
      classId: state.classId,
      subjectId: state.subjectId,
      paperType: "MCQ",
      targetCount: 2,
    },
    select: { id: true },
  });
  state.slotId = slot.id;

  const paper = await db.paper.create({
    data: {
      institutionId: state.institutionId,
      examId: state.examId,
      slotId: state.slotId,
      classId: state.classId,
      subjectId: state.subjectId,
      title: `M20 Paper ${suffix}`,
      paperType: "MCQ",
      totalMarks: 2,
      createdById: state.adminUserId,
    },
    select: { id: true },
  });
  state.paperId = paper.id;

  const section = await db.paperSection.create({
    data: { paperId: state.paperId, title: "Section A", order: 1 },
    select: { id: true },
  });
  state.sectionId = section.id;

  const [item1, item2] = await Promise.all([
    db.paperItem.create({
      data: {
        paperId: state.paperId,
        sectionId: state.sectionId,
        questionId: state.q1,
        position: 1,
        marks: 1,
      },
      select: { id: true },
    }),
    db.paperItem.create({
      data: {
        paperId: state.paperId,
        sectionId: state.sectionId,
        questionId: state.q2,
        position: 2,
        marks: 1,
      },
      select: { id: true },
    }),
  ]);
  state.item1 = item1.id;
  state.item2 = item2.id;

  const template = await db.paperTemplate.create({
    data: {
      institutionId: state.institutionId,
      name: `M20 Template ${suffix}`,
      paperType: "MCQ",
    },
    select: { id: true },
  });
  state.templateId = template.id;

  const backup = await startBackupJob({
    target: { scope: "INSTITUTION", institutionId: state.institutionId },
    categories: ["questions", "exams", "papers"],
    actorId: state.adminUserId,
    label: "M20 Backup",
  });
  archiveKey = (await db.dataTransferJob.findUniqueOrThrow({
    where: { id: backup.id },
    select: { filePath: true },
  })).filePath as string;

  const snapshot = await drainBackup(backup.id);
  expect(snapshot.status).toBe("SUCCEEDED");
});

afterAll(async () => {
  const jobs = await db.dataTransferJob.findMany({
    where: { institutionId: state.institutionId },
    select: { id: true, kind: true },
  });
  for (const job of jobs) {
    if (job.kind === "BACKUP") await deleteBackupJob(job.id);
    else await deleteRestoreJob(job.id);
  }

  await db.membership.deleteMany({ where: { institutionId: state.institutionId } });
  await db.paperItem.deleteMany({ where: { paper: { institutionId: state.institutionId } } });
  await db.paperSection.deleteMany({ where: { paper: { institutionId: state.institutionId } } });
  await db.paperVersion.deleteMany({ where: { paper: { institutionId: state.institutionId } } });
  await db.paper.deleteMany({ where: { institutionId: state.institutionId } });
  await db.examSlot.deleteMany({ where: { exam: { institutionId: state.institutionId } } });
  await db.exam.deleteMany({ where: { institutionId: state.institutionId } });
  await db.paperTemplate.deleteMany({ where: { institutionId: state.institutionId } });
  await db.question.deleteMany({ where: { institutionId: state.institutionId } });
  await db.role.deleteMany({ where: { institutionId: state.institutionId } });
  await db.permission.deleteMany({
    where: { key: `m20.test.${suffix}` },
  });
  await db.institution.delete({ where: { id: state.institutionId } });
  await db.user.deleteMany({
    where: { id: { in: [state.adminUserId, state.teacherUserId] } },
  });
  await db.classSubject.delete({ where: { id: state.classSubjectId } }).catch(() => undefined);
  await db.class.delete({ where: { id: state.classId } }).catch(() => undefined);
  await db.subject.delete({ where: { id: state.subjectId } }).catch(() => undefined);

  await removeBackupDir(state.institutionId).catch(() => undefined);
  await db.$disconnect();
});

describe("backup file", () => {
  it("starts with a header that names the institute and its categories", async () => {
    const lines = (await readFile(resolveBackupPath(archiveKey), "utf8"))
      .split("\n")
      .filter((line) => line.trim().length > 0);

    const header = JSON.parse(lines[0]) as BackupHeader;
    expect(header.t).toBe("meta");
    expect(header.format).toBe(BACKUP_FORMAT);
    expect(header.version).toBe(BACKUP_VERSION);
    expect(header.scope).toBe("INSTITUTION");
    expect(header.institution?.id).toBe(state.institutionId);
    expect([...header.categories].sort()).toEqual(["exams", "papers", "questions"]);
    expect(header.counts).toMatchObject({ questions: 2, exams: 2, papers: 4 });

    const end = JSON.parse(lines[lines.length - 1]) as EndLine;
    expect(end.t).toBe("end");
    expect(end.rows).toBe(8);
    expect(end.counts.total).toBe(8);

    const rowLines = lines.filter((line) => (JSON.parse(line) as { t: string }).t === "row");
    expect(rowLines).toHaveLength(8);
    expect(lines).toHaveLength(1 + 8 + 1);
  });

  it("never writes another institute's rows", async () => {
    const text = await readFile(resolveBackupPath(archiveKey), "utf8");
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      const parsed = JSON.parse(line) as { t: string; v?: { institutionId?: unknown } };
      if (parsed.t !== "row" || !("institutionId" in (parsed.v ?? {}))) continue;
      expect(parsed.v?.institutionId).toBe(state.institutionId);
    }
  });
});

describe("restore replaces instead of duplicating", () => {
  it("brings back deleted rows with their original ids and drops rows added later", async () => {
    const q3 = await db.question.create({
      data: {
        institutionId: state.institutionId,
        classId: state.classId,
        subjectId: state.subjectId,
        classSubjectId: state.classSubjectId,
        type: "MCQ",
        payload: { stem: "Added after the backup", options: {}, answer: "A" },
      },
      select: { id: true },
    });
    const template2 = await db.paperTemplate.create({
      data: {
        institutionId: state.institutionId,
        name: `M20 Template 2 ${suffix}`,
        paperType: "MCQ",
      },
      select: { id: true },
    });

    await db.paperItem.delete({ where: { id: state.item2 } });
    await db.question.delete({ where: { id: state.q2 } });

    const snapshot = await restoreArchive(archiveKey, ["questions", "exams", "papers"]);
    expect(snapshot.status).toBe("SUCCEEDED");

    expect(await institutionQuestionIds()).toEqual([state.q1, state.q2].sort());
    expect(await db.question.findUnique({ where: { id: q3.id } })).toBeNull();

    const items = await db.paperItem.findMany({
      where: { paperId: state.paperId },
      select: { id: true, questionId: true },
    });
    expect(items.map((item) => item.id).sort()).toEqual([state.item1, state.item2].sort());
    expect(await institutionPaperItems()).toBe(2);
    expect(await institutionPaperSections()).toBe(1);
    expect(await institutionExamSlots()).toBe(1);
    expect(await db.paper.count({ where: { institutionId: state.institutionId } })).toBe(1);

    // An unselected category is never touched.
    expect(await db.paperTemplate.findUnique({ where: { id: state.templateId } })).not.toBeNull();
    expect(await db.paperTemplate.findUnique({ where: { id: template2.id } })).not.toBeNull();
  });

  it("does not grow the table when the same file is restored twice more", async () => {
    const first = await restoreArchive(archiveKey, ["questions", "exams", "papers"]);
    expect(first.status).toBe("SUCCEEDED");
    const second = await restoreArchive(archiveKey, ["questions", "exams", "papers"]);
    expect(second.status).toBe("SUCCEEDED");

    expect(await db.question.count({ where: { institutionId: state.institutionId } })).toBe(2);
    expect(await institutionPaperItems()).toBe(2);
    expect(await institutionPaperSections()).toBe(1);
    expect(await db.paper.count({ where: { institutionId: state.institutionId } })).toBe(1);
    expect(await db.exam.count({ where: { institutionId: state.institutionId } })).toBe(1);
  });
});

describe("scope refusals", () => {
  it("refuses a file from another institute", async () => {
    const text = await readFile(resolveBackupPath(archiveKey), "utf8");
    const refused = await uploadText(text, "INSTITUTION", `other-${suffix}`);
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.error).toBe(
        "That backup belongs to a different institute and cannot be restored here.",
      );
    }
  });

  it("refuses a platform file in an institute", async () => {
    const text = [
      serializeLine({
        t: "meta",
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        scope: "PLATFORM",
        createdAt: new Date().toISOString(),
        institution: null,
        categories: ["taxonomy"],
        counts: {},
        appVersion: "test",
      }),
      serializeLine({ t: "end", rows: 0, mediaBytes: 0, counts: {} }),
    ].join("\n");

    const refused = await uploadText(text, "INSTITUTION", state.institutionId);
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.error).toBe(
        "This is a platform backup and can only be restored by a platform admin.",
      );
    }
  });
});

describe("staff restore", () => {
  it("brings back a deleted custom role and membership without touching system roles", async () => {
    const systemPermissionsBefore = await db.rolePermission.count({
      where: { roleId: state.adminRoleId },
    });

    const staff = await startBackupJob({
      target: { scope: "INSTITUTION", institutionId: state.institutionId },
      categories: expandSelection("INSTITUTION", ["staff"]),
      actorId: state.adminUserId,
      label: "M20 Staff",
    });
    const snapshot = await drainBackup(staff.id);
    expect(snapshot.status).toBe("SUCCEEDED");

    const staffArchive = (
      await db.dataTransferJob.findUniqueOrThrow({
        where: { id: staff.id },
        select: { filePath: true },
      })
    ).filePath as string;

    await db.membership.delete({ where: { id: state.teacherMembershipId } });
    await db.role.delete({ where: { id: state.customRoleId } });
    expect(await db.rolePermission.count({ where: { roleId: state.customRoleId } })).toBe(0);

    const restored = await restoreArchive(staffArchive, ["staff"]);
    expect(restored.status).toBe("SUCCEEDED");

    const role = await db.role.findUnique({
      where: { id: state.customRoleId },
      select: { id: true, isSystem: true, institutionId: true },
    });
    expect(role).toMatchObject({
      id: state.customRoleId,
      isSystem: false,
      institutionId: state.institutionId,
    });
    expect(await db.rolePermission.count({ where: { roleId: state.customRoleId } })).toBe(1);

    const membership = await db.membership.findUnique({
      where: { id: state.teacherMembershipId },
      select: { id: true, roleId: true, userId: true },
    });
    expect(membership).toEqual({
      id: state.teacherMembershipId,
      roleId: state.customRoleId,
      userId: state.teacherUserId,
    });

    // The acting admin keeps their own membership and the system role is untouched.
    const adminMembership = await db.membership.findUnique({
      where: { id: state.adminMembershipId },
      select: { roleId: true },
    });
    expect(adminMembership?.roleId).toBe(state.adminRoleId);
    expect(await db.rolePermission.count({ where: { roleId: state.adminRoleId } })).toBe(
      systemPermissionsBefore,
    );
  });
});

const PNG_1X1 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

function hostileBackup(input: {
  institutionId: string;
  categories: BackupCategoryKey[];
  rows?: { c: BackupCategoryKey; m: BackupModelKey; v: Row }[];
  media?: { key: string; mimeType: string; data: string }[];
  users?: { id: string; name: string; email: string; phone: string | null }[];
}) {
  const lines: string[] = [
    serializeLine({
      t: "meta",
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      scope: "INSTITUTION",
      createdAt: new Date().toISOString(),
      institution: { id: input.institutionId, name: "Hostile" },
      categories: input.categories,
      counts: {},
      appVersion: "test",
    }),
    ...(input.users ?? []).map((user) => serializeLine({ t: "user", v: user })),
    ...(input.rows ?? []).map((row) =>
      serializeLine({ t: "row", c: row.c, m: row.m, v: row.v }),
    ),
    ...(input.media ?? []).map((item) => {
      const bytes = Buffer.from(item.data, "base64");
      return serializeLine({
        t: "media",
        key: item.key,
        mimeType: item.mimeType,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        data: item.data,
      });
    }),
    serializeLine({
      t: "end",
      rows: input.rows?.length ?? 0,
      mediaBytes: 0,
      counts: {},
    }),
  ];
  return lines.join("");
}

const hostileJobIds: string[] = [];

/** Uploads a hostile archive into the given institute and drains the restore. */
async function restoreHostile(
  text: string,
  institutionId: string,
  categories: BackupCategoryKey[],
) {
  const uploaded = await uploadText(text, "INSTITUTION", institutionId);
  expect(uploaded.ok, uploaded.ok ? "" : uploaded.error).toBe(true);
  if (!uploaded.ok) throw new Error(uploaded.error);
  hostileJobIds.push(uploaded.jobId);

  const started = await startRestoreJob({
    jobId: uploaded.jobId,
    categories,
    actorId: state.adminUserId,
  });
  expect(started.ok, started.ok ? "" : started.error).toBe(true);
  if (!started.ok) throw new Error(started.error);

  return drainRestore(started.id);
}

describe("hostile archives", () => {
  const other = { institutionId: "", questionId: "" };
  const writtenFiles: string[] = [];

  beforeAll(async () => {
    const institution = await db.institution.create({
      data: {
        name: `M20 Other ${suffix}`,
        slug: `m20-other-${suffix}`,
        code: `M20O-${suffix}`,
        type: "SCHOOL",
      },
      select: { id: true },
    });
    other.institutionId = institution.id;

    const question = await db.question.create({
      data: {
        institutionId: other.institutionId,
        classId: state.classId,
        subjectId: state.subjectId,
        classSubjectId: state.classSubjectId,
        type: "MCQ",
        payload: { stem: "Other institute only", options: {}, answer: "A" },
      },
      select: { id: true },
    });
    other.questionId = question.id;
  });

  afterAll(async () => {
    const jobs = await db.dataTransferJob.findMany({
      where: { id: { in: hostileJobIds } },
      select: { id: true, kind: true },
    });
    for (const job of jobs) {
      if (job.kind === "BACKUP") await deleteBackupJob(job.id);
      else await deleteRestoreJob(job.id);
    }
    for (const file of writtenFiles) await rm(file, { force: true });

    await db.question.deleteMany({ where: { institutionId: other.institutionId } });
    await db.institution.delete({ where: { id: other.institutionId } });
  });

  it("skips rows whose id already belongs to another institute", async () => {
    const text = hostileBackup({
      institutionId: other.institutionId,
      categories: ["questions"],
      rows: [
        {
          c: "questions",
          m: "question",
          v: {
            id: state.q1,
            institutionId: other.institutionId,
            classId: state.classId,
            subjectId: state.subjectId,
            classSubjectId: state.classSubjectId,
            type: "MCQ",
            payload: { stem: "Hijacked", options: {}, answer: "B" },
          },
        },
      ],
    });

    const snapshot = await restoreHostile(text, other.institutionId, ["questions"]);
    expect(snapshot.status).toBe("SUCCEEDED");

    const original = await db.question.findUniqueOrThrow({
      where: { id: state.q1 },
      select: { institutionId: true, payload: true },
    });
    expect(original.institutionId).toBe(state.institutionId);
    expect((original.payload as { stem: string }).stem).toBe("One plus one?");

    const uploaded = await db.question.count({
      where: { id: state.q1, institutionId: other.institutionId },
    });
    expect(uploaded).toBe(0);
  });

  it("never updates another institute's profile", async () => {
    const text = hostileBackup({
      institutionId: other.institutionId,
      categories: ["settings"],
      rows: [
        {
          c: "settings",
          m: "institution",
          v: { id: state.institutionId, name: "Hijacked Institute" },
        },
      ],
    });

    const snapshot = await restoreHostile(text, other.institutionId, ["settings"]);
    expect(snapshot.status).toBe("SUCCEEDED");

    const row = await db.institution.findUniqueOrThrow({
      where: { id: state.institutionId },
      select: { name: true },
    });
    expect(row.name).not.toBe("Hijacked Institute");
  });

  it("writes only real images, and only outside the platform's folders", async () => {
    const folder = path.join(process.cwd(), "public", "uploads");
    const htmlKey = `questions/m20-${suffix}.html`;
    const fakePngKey = `questions/m20-${suffix}-fake.png`;
    const bookKey = `books/m20-${suffix}.png`;
    const logoKey = `institutions/m20-${suffix}.png`;
    writtenFiles.push(path.join(folder, logoKey));

    const text = hostileBackup({
      institutionId: other.institutionId,
      categories: ["questions"],
      media: [
        {
          key: htmlKey,
          mimeType: "text/html",
          data: Buffer.from("<script>alert(1)</script>").toString("base64"),
        },
        {
          key: fakePngKey,
          mimeType: "image/png",
          data: Buffer.from("<script>alert(1)</script>").toString("base64"),
        },
        { key: bookKey, mimeType: "image/png", data: PNG_1X1 },
        { key: logoKey, mimeType: "image/png", data: PNG_1X1 },
      ],
    });

    const snapshot = await restoreHostile(text, other.institutionId, ["questions"]);
    expect(snapshot.status).toBe("SUCCEEDED");

    await expect(readFile(path.join(folder, htmlKey))).rejects.toThrow();
    await expect(readFile(path.join(folder, fakePngKey))).rejects.toThrow();
    await expect(readFile(path.join(folder, bookKey))).rejects.toThrow();
    expect((await readFile(path.join(folder, logoKey))).length).toBeGreaterThan(0);
  });

  it("keeps a membership's reference to a built-in role", async () => {
    const membershipId = `m20-${suffix}-role-ref`;
    const text = hostileBackup({
      institutionId: state.institutionId,
      categories: ["staff"],
      users: [
        {
          id: state.teacherUserId,
          name: "M20 Teacher",
          email: `m20-teacher-${suffix}@example.com`,
          phone: null,
        },
      ],
      rows: [
        {
          c: "staff",
          m: "membership",
          v: {
            id: membershipId,
            userId: state.teacherUserId,
            institutionId: state.institutionId,
            roleId: state.adminRoleId,
            status: "ACTIVE",
            title: null,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          },
        },
      ],
    });

    const snapshot = await restoreHostile(text, state.institutionId, ["staff"]);
    expect(snapshot.status).toBe("SUCCEEDED");

    const membership = await db.membership.findUnique({
      where: { id: membershipId },
      select: { roleId: true, userId: true },
    });
    expect(membership).toEqual({
      roleId: state.adminRoleId,
      userId: state.teacherUserId,
    });
  });
});
