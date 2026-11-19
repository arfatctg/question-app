"use server";

import { revalidatePath } from "next/cache";
import type { BookReportReason } from "@prisma/client";
import { getT } from "@/i18n/server";
import { recordAudit } from "@/lib/audit";
import { db } from "@/lib/db";
import type { ReportSnapshot } from "@/lib/books";
import { publishedBookWhere } from "@/lib/books/visibility";
import type { ActionState } from "@/lib/form-state";
import { PERMISSIONS } from "@/lib/permissions";
import { getBooksEnabled } from "@/lib/platform-settings";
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
    const t = await getT();
    if (!(await getBooksEnabled())) {
        return { error: t("Textbooks are turned off.") };
    }
    if (!can(tenant, PERMISSIONS.bookReport)) {
        return {
            error: t("You do not have permission to report textbook content."),
        };
    }

    const limited = checkRateLimit(
        `book-report:${tenant.institution.id}`,
        RATE_LIMITS.bookReport,
    );
    if (!limited.ok) {
        return {
            error: t("Too many reports. Try again in {minutes} minutes.", {
                minutes: Math.ceil(retryAfterSeconds(limited) / 60),
            }),
        };
    }

    const pageId = text(formData, "pageId");
    const reason = text(formData, "reason") as BookReportReason;
    const note = text(formData, "note");

    if (!REASONS.includes(reason)) {
        return { error: t("Choose what is wrong with this text.") };
    }
    if (note.length > MAX_NOTE) {
        return {
            error: t("Keep the note under {count} characters.", {
                count: MAX_NOTE,
            }),
        };
    }

    const page = await db.bookPage.findFirst({
        where: { id: pageId, bookChapter: { book: publishedBookWhere() } },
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

    if (!page) {
        return { error: t("That page is no longer available.") };
    }

    const snapshot: ReportSnapshot = {
        className: page.bookChapter.book.classSubject.class.name,
        subjectName: page.bookChapter.book.classSubject.subject.name,
        bookTitle: page.bookChapter.book.title,
        version: page.bookChapter.book.version,
        chapterTitle: page.bookChapter.title,
        pageNumber: page.pageNumber,
        excerpt: page.plainText.slice(0, EXCERPT_CHARS),
    };

    const report = await db.bookPageReport.create({
        data: {
            institutionId: tenant.institution.id,
            pageId: page.id,
            reporterId: tenant.user.id,
            reason,
            note: note || null,
            snapshot: snapshot as object,
        },
        select: { id: true },
    });

    await recordAudit({
        action: "books.report_created",
        entityType: "BookPageReport",
        entityId: report.id,
        institutionId: tenant.institution.id,
        actorId: tenant.user.id,
        metadata: { pageId: page.id, reason },
    });

    revalidatePath("/master/books/reports");
    return { success: t("Thanks — the platform team will check this text.") };
}
