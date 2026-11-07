import type { Metadata } from "next";
import Link from "next/link";
import {
  BookOpenCheck,
  CheckCircle2,
  ImageIcon,
  Search,
  Upload,
} from "lucide-react";
import type { Prisma, QuestionStatus, QuestionType } from "@prisma/client";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { db } from "@/lib/db";
import { PERMISSIONS } from "@/lib/permissions";
import {
  parseQuestionPayload,
  questionExcerpt,
  QUESTION_STATUS_META,
} from "@/lib/questions";
import { canMaster, requireMasterAccess } from "@/lib/session";
import { QuestionRowActions } from "./row-actions";

export const metadata: Metadata = {
  title: "Global Question Bank",
};

const PAGE_SIZE = 20;
const STATUS_VALUES: QuestionStatus[] = ["DRAFT", "PUBLISHED", "ARCHIVED"];
const TYPE_VALUES: QuestionType[] = ["MCQ", "CQ"];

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
  const session = await requireMasterAccess(PERMISSIONS.questionView);
  const params = await searchParams;

  const q = first(params.q);
  const typeParam = first(params.type) as QuestionType;
  const statusParam = first(params.status) as QuestionStatus;
  const classId = first(params.classId);
  const subjectId = first(params.subjectId);

  const type = TYPE_VALUES.includes(typeParam) ? typeParam : undefined;
  const status = STATUS_VALUES.includes(statusParam) ? statusParam : undefined;

  const where: Prisma.QuestionWhereInput = {
    institutionId: null,
    deletedAt: null,
    ...(type ? { type } : {}),
    ...(status ? { status } : {}),
    ...(classId ? { classId } : {}),
    ...(subjectId ? { subjectId } : {}),
    ...(q ? { searchText: { contains: q, mode: "insensitive" } } : {}),
  };

  const requestedPage = Number.parseInt(first(params.page), 10);
  const page =
    Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1;

  const [total, classes, subjects] = await Promise.all([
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
  ]);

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
      updatedAt: true,
      class: { select: { name: true, nameBn: true } },
      subject: { select: { name: true, nameBn: true } },
      chapter: { select: { title: true, titleBn: true } },
      lesson: { select: { title: true, titleBn: true } },
      media: { take: 1, select: { mediaId: true } },
    },
  });
  const filtered = Boolean(q || type || status || classId || subjectId);

  function hrefFor(targetPage: number) {
    const query = new URLSearchParams();
    if (q) query.set("q", q);
    if (type) query.set("type", type);
    if (status) query.set("status", status);
    if (classId) query.set("classId", classId);
    if (subjectId) query.set("subjectId", subjectId);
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
        title="Global Question Bank"
        description="Publish the shared questions every institution can browse and copy."
        actions={
          <>
            {canImport ? (
              <Button asChild variant="outline">
                <Link href="/master/imports">
                  <Upload />
                  Import
                </Link>
              </Button>
            ) : null}
            {canCreate ? (
              <Button asChild variant="brand">
                <Link href="/master/questions/new">New question</Link>
              </Button>
            ) : null}
          </>
        }
      />

      {first(params.created) || first(params.updated) ? (
        <div className="flex items-center gap-2 rounded-2xl bg-[#e8f2e2] px-4 py-3 text-sm text-[#1d4a00]">
          <CheckCircle2 className="size-4 shrink-0" />
          {first(params.created)
            ? "Question created and saved to the global bank."
            : "Question updated."}
        </div>
      ) : null}

      <Card>
        <CardHeader className="p-5 pb-0">
          <form
            method="get"
            action="/master/questions"
            className="grid gap-3 md:grid-cols-2 xl:grid-cols-6"
          >
            <div className="relative md:col-span-2">
              <Search className="pointer-events-none absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                name="q"
                defaultValue={q}
                placeholder="Search question, options or answers…"
                aria-label="Search questions"
                className="pl-11"
              />
            </div>
            <select
              name="type"
              defaultValue={type ?? ""}
              aria-label="Filter by question type"
              className={SELECT_CLASS}
            >
              <option value="">All types</option>
              <option value="MCQ">MCQ</option>
              <option value="CQ">CQ</option>
            </select>
            <select
              name="status"
              defaultValue={status ?? ""}
              aria-label="Filter by status"
              className={SELECT_CLASS}
            >
              <option value="">All statuses</option>
              <option value="DRAFT">Draft</option>
              <option value="PUBLISHED">Published</option>
              <option value="ARCHIVED">Archived</option>
            </select>
            <select
              name="classId"
              defaultValue={classId}
              aria-label="Filter by class"
              className={SELECT_CLASS}
            >
              <option value="">All classes</option>
              {classes.map((item) => (
                <option key={item.id} value={item.id}>
                  {labelFor(item.name, item.nameBn)}
                </option>
              ))}
            </select>
            <select
              name="subjectId"
              defaultValue={subjectId}
              aria-label="Filter by subject"
              className={SELECT_CLASS}
            >
              <option value="">All subjects</option>
              {subjects.map((item) => (
                <option key={item.id} value={item.id}>
                  {labelFor(item.name, item.nameBn)}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-2 md:col-span-2 xl:col-span-6">
              <Button type="submit" size="sm">
                Apply filters
              </Button>
              {filtered ? (
                <Button asChild variant="ghost" size="sm">
                  <Link href="/master/questions">Clear</Link>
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
                title={filtered ? "No questions match those filters" : "The global bank is empty"}
                description={
                  filtered
                    ? "Try a different search term or clear the filters."
                    : "Add questions manually, import a spreadsheet or extract them from PDFs and photos."
                }
                action={
                  canCreate ? (
                    <Button asChild variant="brand">
                      <Link href="/master/questions/new">Add the first question</Link>
                    </Button>
                  ) : null
                }
              />
            </div>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Question</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Placement</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Marks</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {questions.map((item) => {
                    const payload = parseQuestionPayload(item.payload);
                    const meta = QUESTION_STATUS_META[item.status];
                    const placement = [
                      labelFor(item.class.name, item.class.nameBn),
                      labelFor(item.subject.name, item.subject.nameBn),
                    ];
                    const scope: string[] = [];
                    if (item.chapter)
                      scope.push(labelFor(item.chapter.title, item.chapter.titleBn));
                    if (item.lesson)
                      scope.push(labelFor(item.lesson.title, item.lesson.titleBn));

                    return (
                      <TableRow key={item.id}>
                        <TableCell className="max-w-md">
                          <Link
                            href={`/master/questions/${item.id}`}
                            className="line-clamp-2 font-medium text-foreground hover:underline"
                          >
                            {payload ? questionExcerpt(payload.stem, 140) : "(unreadable question)"}
                          </Link>
                          <div className="mt-1 flex items-center gap-2 text-xs">
                            {scope.length ? <span>{scope.join(" · ")}</span> : null}
                            {item.media.length ? (
                              <span className="inline-flex items-center gap-1">
                                <ImageIcon className="size-3" />
                                image
                              </span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant={item.type === "MCQ" ? "brand" : "outline"}>
                            {item.type}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-sm">
                          {placement.join(" · ")}
                        </TableCell>
                        <TableCell>
                          <Badge variant={meta.variant}>{meta.label}</Badge>
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {item.marks ?? "—"}
                        </TableCell>
                        <TableCell>
                          <QuestionRowActions
                            questionId={item.id}
                            status={item.status}
                            canUpdate={canUpdate}
                            canPublish={canPublish}
                            canDelete={canDelete}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>

              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <p className="text-sm text-muted-foreground">
                  Showing {start}–{end} of {total} question
                  {total === 1 ? "" : "s"}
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
                        <Link href={hrefFor(currentPage - 1)}>Previous</Link>
                      ) : (
                        <span>Previous</span>
                      )}
                    </Button>
                    <span className="text-sm text-muted-foreground tabular-nums">
                      Page {currentPage} of {totalPages}
                    </span>
                    <Button
                      asChild={currentPage < totalPages}
                      variant="outline"
                      size="sm"
                      disabled={currentPage >= totalPages}
                    >
                      {currentPage < totalPages ? (
                        <Link href={hrefFor(currentPage + 1)}>Next</Link>
                      ) : (
                        <span>Next</span>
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
