"use server";

import { revalidatePath } from "next/cache";
import type { BookReportReason } from "@prisma/client";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { ReportSnapshot } from "@/lib/books";
import { publishedBookWhere } from "@/lib/books/visibility";
import type { ActionState } from "@/lib/form-state";
import { PERMISSIONS } from "@/lib/permissions";
import {
    RATE_LIMITS,
    checkRateLimit,
    retryAfterSeconds,
} from "@/lib/rate-limit";
import { can, requireTenant } from "@/lib/tenant";

const REASONS: BookReportReason[] = [
    "WRONG_CONTENT",
    "MISSPELLING",
    "MISSING_CONTENT",
    "OTHER",
];

const MAX_NOTE = 1000;
const EXCERPT_CHARS = 400;

function text(formData: FormData, key: string) {
    const value = formData.get(key);
    return typeof value === "string" ? value.trim() : "";
}

export async function createBookReport(
    _state: ActionState,
    formData: FormData,
): Promise<ActionState> {
    const tenant = await requireTenant();
    if (!can(tenant, PERMISSIONS.bookReport)) {
        return { error: "You do not have permission to report textbook content." };
    }

    const limited = checkRateLimit(
        `book-report:${tenant.institution.id}`,
        RATE_LIMITS.bookReport,
    );
    if (!limited.ok) {
        return {
            error: `Too many reports. Try again in ${Math.ceil(retryAfterSeconds(limited) / 60)} minutes.`,
        };
    }

    const contentId = text(formData, "contentId");
    const reason = text(formData, "reason") as BookReportReason;
    const note = text(formData, "note");

    if (!REASONS.includes(reason)) {
        return { error: "Choose what is wrong with this text." };
    }
    if (note.length > MAX_NOTE) {
        return { error: `Keep the note under ${MAX_NOTE} characters.` };
    }

    const content = await db.bookContent.findFirst({
        where: { id: contentId, bookChapter: { book: publishedBookWhere() } },
        select: {
            id: true,
            pageNumber: true,
            plainText: true,
            bookChapter: {
                select: {
                    title: true,
                    book: {
                        select: {
                            title: true,
                            version: true,
                            classSubject: {
                                select: {
                                    class: { select: { name: true } },
                                    subject: { select: { name: true } },
                                },
                            },
                        },
                    },
                },
            },
        },
    });

    if (!content) {
        return { error: "That text is no longer available." };
    }

    const snapshot: ReportSnapshot = {
        className: content.bookChapter.book.classSubject.class.name,
        subjectName: content.bookChapter.book.classSubject.subject.name,
        bookTitle: content.bookChapter.book.title,
        version: content.bookChapter.book.version,
        chapterTitle: content.bookChapter.title,
        pageNumber: content.pageNumber,
        excerpt: content.plainText.slice(0, EXCERPT_CHARS),
    };

    const report = await db.bookContentReport.create({
        data: {
            institutionId: tenant.institution.id,
            contentId: content.id,
            reporterId: tenant.user.id,
            reason,
            note: note || null,
            snapshot: snapshot as object,
        },
        select: { id: true },
    });

    await recordAudit({
        action: "books.report_created",
        entityType: "BookContentReport",
        entityId: report.id,
        institutionId: tenant.institution.id,
        actorId: tenant.user.id,
        metadata: { contentId: content.id, reason },
    });

    revalidatePath("/master/books/reports");
    return { success: "Thanks — the platform team will check this text." };
}
