import * as crypto from "crypto";
import { PrismaClient } from "@prisma/client";

const p = new PrismaClient();
const DRY_RUN = process.argv.includes("--dry-run");

function stripTags(s: string): string {
  return String(s ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function fp(type: string, payload: any): string {
  const raw = JSON.stringify({
    type,
    stem: stripTags(payload.stem || ""),
    parts: (payload.parts || []).map((x: any) => stripTags(x.text || "")),
  });
  return crypto.createHash("sha256").update(raw).digest("hex");
}

async function main() {
  const primaryClasses = await p.class.findMany({
    where: { level: { lte: 5 } },
    select: { id: true },
  });
  const cIds = primaryClasses.map((c) => c.id);

  const candidates = await p.question.findMany({
    where: {
      classId: { in: cIds },
      type: "CQ",
      deletedAt: null,
      questionTypeKey: { not: "srijonshil" },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });

  const multiPart = candidates.filter((q) => {
    const pl = q.payload as any;
    return Array.isArray(pl?.parts) && pl.parts.length > 1;
  });

  console.log(`Found ${multiPart.length} Play-5 multi-part CQ rows to split (DRY_RUN=${DRY_RUN})`);

  let updatedOriginal = 0;
  let createdItems = 0;
  let updatedSnapshots = 0;

  for (const q of multiPart) {
    const pl = q.payload as any;
    const parts = pl.parts as Array<{ key: string; text: string; marks?: number; answer?: string }>;
    const stemPrefix = stripTags(pl.stem || "") ? `${String(pl.stem).trim()}\n` : "";

    const buildSinglePayload = (pt: { text: string; marks?: number; answer?: string }) => ({
      stem: "",
      parts: [
        {
          key: "a",
          text: `${stemPrefix}${String(pt.text ?? "").trim()}`.trim(),
          marks: typeof pt.marks === "number" && pt.marks > 0 ? pt.marks : 1,
          answer: String(pt.answer ?? "").trim(),
        },
      ],
    });

    const firstPl = buildSinglePayload(parts[0]);
    const firstMarks = firstPl.parts[0].marks;
    const firstFp = fp("CQ", firstPl);
    const firstSearch = stripTags(firstPl.parts[0].text).slice(0, 4000);

    if (!DRY_RUN) {
      try {
        await p.question.update({
          where: { id: q.id },
          data: {
            marks: firstMarks,
            payload: firstPl,
            searchText: firstSearch,
            fingerprint: firstFp,
          },
        });
      } catch (e: any) {
        if (e?.code === "P2002") {
          await p.question.update({
            where: { id: q.id },
            data: {
              marks: firstMarks,
              payload: firstPl,
              searchText: firstSearch,
              fingerprint: `${firstFp.slice(0, 56)}_${q.id.slice(-7)}`,
            },
          });
        } else throw e;
      }

      const pItems = await p.paperItem.findMany({ where: { questionId: q.id } });
      for (const pi of pItems) {
        const snap = (pi.snapshot ?? {}) as any;
        await p.paperItem.update({
          where: { id: pi.id },
          data: {
            marks: firstMarks,
            snapshot: { ...snap, marks: firstMarks, payload: firstPl },
          },
        });
        updatedSnapshots++;
      }
    }
    updatedOriginal++;

    for (let i = 1; i < parts.length; i++) {
      const subPl = buildSinglePayload(parts[i]);
      const subMarks = subPl.parts[0].marks;
      const subFp = fp("CQ", subPl);
      const subSearch = stripTags(subPl.parts[0].text).slice(0, 4000);

      if (!DRY_RUN) {
        try {
          await p.question.create({
            data: {
              institutionId: q.institutionId,
              classSubjectId: q.classSubjectId,
              classId: q.classId,
              subjectId: q.subjectId,
              chapterId: q.chapterId,
              lessonId: q.lessonId,
              type: "CQ",
              questionTypeKey: q.questionTypeKey,
              language: q.language,
              difficulty: q.difficulty,
              status: q.status,
              marks: subMarks,
              payload: subPl,
              searchText: subSearch,
              fingerprint: subFp,
              source: q.source,
              sourceType: q.sourceType,
              unlisted: q.unlisted,
              createdById: q.createdById,
            },
          });
          createdItems++;
        } catch (e: any) {
          if (e?.code !== "P2002") throw e;
        }
      } else {
        createdItems++;
      }
    }
  }

  console.log({ DRY_RUN, updatedOriginal, createdItems, updatedSnapshots });
}

main().finally(() => p.$disconnect());
