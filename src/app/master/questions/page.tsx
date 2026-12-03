import type { Metadata } from "next";
import Link from "next/link";
import { BookOpenCheck, CheckCircle2, Search, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/lib/db";
import { typeLabelFor } from "@/lib/paper-groups";
import { PERMISSIONS } from "@/lib/permissions";
import {
  buildGlobalQuestionWhere,
  readGlobalQuestionFilters,
} from "@/lib/question-bank-query";
import {
  buildQuestionTypeFilterOptions,
  questionTypeFilterValue,
} from "@/lib/question-type-filter";
import { loadActiveSectionTypes } from "@/lib/section-types";
import { parseQuestionPayload, payloadExcerpt } from "@/lib/questions";
import { canMaster, requireMasterAccess } from "@/lib/session";
import { resolveClassSubject } from "@/lib/taxonomy-alias";
import { QuestionTable, type QuestionTableRow } from "./question-table";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Global Question Bank") };
}

const PAGE_SIZE = 20;

const SELECT_CLASS =
  "h-11 w-full rounded-full border border-transparent bg-surface px-4 text-sm text-foreground outline-none transition focus-visible:border-border focus-visible:bg-white focus-visible:ring-2 focus-visible:ring-ring/25";

function first(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim() : "";
}

function labelFor(title: string, titleBn: string | null) {
  return titleBn && titleBn !== title ? `${titleBn} · ${title}` : title;
}

export default async function GlobalQuestionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const t = await getT();
  const session = await requireMasterAccess(PERMISSIONS.questionView);
  const params = await searchParams;

  const filters = readGlobalQuestionFilters(params);
  const {
    q,
    type,
    status,
    classId,
    subjectId,
    chapterId,
    questionTypeKey,
    sourceType,
  } = filters;
  const where = await buildGlobalQuestionWhere(filters);
  const locale = await getLocale();
  const bengali = locale === "bn";
  const sectionTypes = await loadActiveSectionTypes();

  const requestedPage = Number.parseInt(first(params.page), 10);
  const page =
    Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;

  const [total, classes, subjects, draftCount, matchingDraftCount] =
    await Promise.all([
      db.question.count({ where }),
      db.class.findMany({
        where: { isActive: true },
        orderBy: { level: "asc" },
        select: { id: true, name: true, nameBn: true },
      }),
      db.subject.findMany({
        where: { isActive: true },
        orderBy: { name: "asc" },
        select: { id: true, name: true, nameBn: true },
      }),
      db.question.count({
        where: {
          institutionId: null,
          deletedAt: null,
          status: "DRAFT",
          type: { in: ["MCQ", "CQ"] },
        },
      }),
      db.question.count({ where: { ...where, status: "DRAFT" } }),
    ]);

  const classSubject =
    classId && subjectId ? await resolveClassSubject(classId, subjectId) : null;
  const chapters = classSubject
    ? await db.chapter.findMany({
        where: { classSubjectId: classSubject.id },
        orderBy: { order: "asc" },
        select: { id: true, title: true, titleBn: true },
      })
    : [];

  const typeWhere = await buildGlobalQuestionWhere({
    ...filters,
    questionTypeKey: "",
    sourceType: "",
  });
  const [typeKeyGroups, sourceTypeGroups] = await Promise.all([
    db.question.groupBy({
      by: ["questionTypeKey"],
      where: { ...typeWhere, questionTypeKey: { not: null } },
    }),
    db.question.groupBy({
      by: ["sourceType"],
      where: { ...typeWhere, sourceType: { not: null } },
      orderBy: { sourceType: "asc" },
    }),
  ]);
  const typeOptions = buildQuestionTypeFilterOptions({
    keys: typeKeyGroups
      .map((group) => group.questionTypeKey)
      .filter((key): key is string => Boolean(key)),
    sourceTypes: sourceTypeGroups
      .map((group) => group.sourceType)
      .filter((label): label is string => Boolean(label)),
    types: sectionTypes,
    bengali,
  });

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const start = total === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const end = Math.min(currentPage * PAGE_SIZE, total);

  const questions = await db.question.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    skip: (currentPage - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: {
      id: true,
      type: true,
      status: true,
      language: true,
      marks: true,
      payload: true,
      questionTypeKey: true,
      sourceType: true,
      updatedAt: true,
      class: { select: { name: true, nameBn: true } },
      subject: { select: { name: true, nameBn: true } },
      chapter: { select: { title: true, titleBn: true } },
      lesson: { select: { title: true, titleBn: true } },
      media: { take: 1, select: { mediaId: true } },
    },
  });
  const filtered = Boolean(
    q ||
      type ||
      status ||
      classId ||
      subjectId ||
      chapterId ||
      questionTypeKey ||
      sourceType,
  );

  const tableRows: QuestionTableRow[] = questions.map((item) => {
    const payload = parseQuestionPayload(item.payload);
    const questionTypeLabel = typeLabelFor(
      {
        type: item.type,
        questionTypeKey: item.questionTypeKey,
        sourceType: item.sourceType,
      },
      sectionTypes,
    );
    const scope: string[] = [];
    if (item.chapter)
      scope.push(labelFor(item.chapter.title, item.chapter.titleBn));
    if (item.lesson)
      scope.push(labelFor(item.lesson.title, item.lesson.titleBn));

    return {
      id: item.id,
      type: item.type,
      status: item.status,
      excerpt: payload
        ? payloadExcerpt(payload, 140)
        : t("(unreadable question)"),
      classLabel: labelFor(item.class.name, item.class.nameBn),
      subjectLabel: labelFor(item.subject.name, item.subject.nameBn),
      questionTypeLabel: bengali
        ? questionTypeLabel.labelBn
        : questionTypeLabel.label,
      scope,
      hasImage: item.media.length > 0,
      marks: item.marks,
    };
  });

  const typeFilterValue = questionTypeFilterValue(filters);
  const tableFilters: Record<string, string> = {
    q,
    classId,
    subjectId,
    chapterId,
    ...(typeFilterValue ? { questionType: typeFilterValue } : {}),
    ...(type ? { type } : {}),
    ...(status ? { status } : {}),
  };

  function hrefFor(targetPage: number) {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    if (type) query.set("type", type);
    if (status) query.set("status", status);
    if (classId) query.set("classId", classId);
    if (subjectId) query.set("subjectId", subjectId);
    if (chapterId) query.set("chapterId", chapterId);
    if (typeFilterValue) query.set("questionType", typeFilterValue);
    if (targetPage > 1) query.set("page", String(targetPage));
    const suffix = query.toString();
    return suffix ? `/master/questions?${suffix}` : "/master/questions";
  }

  const canUpdate = canMaster(session, PERMISSIONS.questionUpdate);
  const canPublish = canMaster(session, PERMISSIONS.questionPublish);
  const canDelete = canMaster(session, PERMISSIONS.questionDelete);
  const canCreate = canMaster(session, PERMISSIONS.questionCreate);
  const canImport = canMaster(session, PERMISSIONS.questionImport);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Global Question Bank")}
        description={t("Publish the shared questions every institution can browse and copy.")}
        actions={
          <>
            {canImport ? (
              <Button asChild variant="outline">
                <Link href="/master/imports">
                  <Upload />
                  {t("Import")}
                </Link>
              </Button>
            ) : null}
            {canCreate ? (
              <Button asChild variant="brand">
                <Link href="/master/questions/new">{t("New question")}</Link>
              </Button>
            ) : null}
          </>
        }
      />

      {first(params.created) || first(params.updated) ? (
        <div className="flex items-center gap-2 rounded-2xl bg-[#e8f2e2] px-4 py-3 text-sm text-[#1d4a00]">
          <CheckCircle2 className="size-4 shrink-0" />
          {first(params.created)
            ? t("Question created and saved to the global bank.")
            : t("Question updated.")}
        </div>
      ) : null}

      <Card>
        <CardHeader className="p-5 pb-0">
          <form
            method="get"
            action="/master/questions"
            className="grid gap-3 md:grid-cols-2 xl:grid-cols-4"
          >
            <div className="relative md:col-span-2">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                name="q"
                defaultValue={q}
                placeholder={t("Search question, options or answers…")}
                aria-label={t("Search questions")}
                className="pl-11"
              />
            </div>
            <select
              name="type"
              defaultValue={type ?? ""}
              aria-label={t("Filter by question type")}
              className={SELECT_CLASS}
            >
              <option value="">{t("All types")}</option>
              <option value="MCQ">{t("MCQ")}</option>
              <option value="CQ">{t("CQ")}</option>
            </select>
            <select
              name="questionType"
              defaultValue={typeFilterValue}
              aria-label={t("Filter by question type")}
              className={SELECT_CLASS}
              disabled={typeOptions.length === 0}
            >
              <option value="">{t("All question types")}</option>
              {typeOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <select
              name="status"
              defaultValue={status ?? ""}
              aria-label={t("Filter by status")}
              className={SELECT_CLASS}
            >
              <option value="">{t("All statuses")}</option>
              <option value="DRAFT">{t("Draft")}</option>
              <option value="PUBLISHED">{t("Published")}</option>
              <option value="ARCHIVED">{t("Archived")}</option>
            </select>
            <select
              name="classId"
              defaultValue={classId}
              aria-label={t("Filter by class")}
              className={SELECT_CLASS}
            >
              <option value="">{t("All classes")}</option>
              {classes.map((item) => (
                <option key={item.id} value={item.id}>
                  {labelFor(item.name, item.nameBn)}
                </option>
              ))}
            </select>
            <select
              name="subjectId"
              defaultValue={subjectId}
              aria-label={t("Filter by subject")}
              className={SELECT_CLASS}
            >
              <option value="">{t("All subjects")}</option>
              {subjects.map((item) => (
                <option key={item.id} value={item.id}>
                  {labelFor(item.name, item.nameBn)}
                </option>
              ))}
            </select>
            {chapters.length > 0 ? (
              <select
                name="chapterId"
                defaultValue={chapterId}
                aria-label={t("Filter by chapter")}
                className={SELECT_CLASS}
              >
                <option value="">{t("All chapters")}</option>
                {chapters.map((item) => (
                  <option key={item.id} value={item.id}>
                    {labelFor(item.title, item.titleBn)}
                  </option>
                ))}
              </select>
            ) : null}
            <div className="flex items-center gap-2 md:col-span-2 xl:col-span-4">
              <Button type="submit" size="sm">
                {t("Apply filters")}
              </Button>
              {filtered ? (
                <Button asChild variant="ghost" size="sm">
                  <Link href="/master/questions">{t("Clear")}</Link>
                </Button>
              ) : null}
            </div>
          </form>
        </CardHeader>

        <CardContent className="p-0 pt-4">
          {questions.length === 0 ? (
            <div className="p-5 pt-0">
              <EmptyState
                icon={BookOpenCheck}
                title={filtered ? t("No questions match those filters") : t("The global bank is empty")}
                description={
                  filtered
                    ? t("Try a different search term or clear the filters.")
                    : t("Add questions manually, import a spreadsheet or extract them from PDFs and photos.")
                }
                action={
                  canCreate ? (
                    <Button asChild variant="brand">
                      <Link href="/master/questions/new">{t("Add the first question")}</Link>
                    </Button>
                  ) : null
                }
              />
            </div>
          ) : (
            <>
              <QuestionTable
                rows={tableRows}
                canUpdate={canUpdate}
                canPublish={canPublish}
                canDelete={canDelete}
                draftCount={draftCount}
                matchingDraftCount={matchingDraftCount}
                filters={tableFilters}
              />

              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <p className="text-sm text-muted-foreground">
                  {t.plural(total, {
                    one: "Showing {start}–{end} of {count} question",
                    other: "Showing {start}–{end} of {count} questions",
                  }, { start, end })}
                </p>
                {totalPages > 1 ? (
                  <div className="flex items-center gap-2">
                    <Button
                      asChild={currentPage > 1}
                      variant="outline"
                      size="sm"
                      disabled={currentPage <= 1}
                    >
                      {currentPage > 1 ? (
                        <Link href={hrefFor(currentPage - 1)}>{t("Previous")}</Link>
                      ) : (
                        <span>{t("Previous")}</span>
                      )}
                    </Button>
                    <span className="text-sm text-muted-foreground tabular-nums">
                      {t("Page {page} of {pageCount}", { page: currentPage, pageCount: totalPages })}
                    </span>
                    <Button
                      asChild={currentPage < totalPages}
                      variant="outline"
                      size="sm"
                      disabled={currentPage >= totalPages}
                    >
                      {currentPage < totalPages ? (
                        <Link href={hrefFor(currentPage + 1)}>{t("Next")}</Link>
                      ) : (
                        <span>{t("Next")}</span>
                      )}
                    </Button>
                  </div>
                ) : null}
              </div>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
