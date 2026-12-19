import type { Metadata } from "next";
import { cookies } from "next/headers";
import { FileCheck2, FilePlus2, FileQuestion } from "lucide-react";
import { LinkListCard } from "@/components/link-list-card";
import { StatCard } from "@/components/stat-card";
import { PageHeader } from "@/components/ui/page-header";
import { getT } from "@/i18n/server";
import { db } from "@/lib/db";
import {
  PERMISSIONS,
  hasPermission,
  permissionScope,
} from "@/lib/permissions";
import { payloadExcerpt, type QuestionPayload } from "@/lib/questions";
import { requireTenant } from "@/lib/tenant";
import {
  OnboardingChecklist,
  type OnboardingStep,
} from "./onboarding-checklist";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Home") };
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireTenant();
  const t = await getT();
  const query = await searchParams;
  const institutionId = tenant.institution.id;

  const questionScope = tenant.user.isPlatformAdmin
    ? "ALL"
    : permissionScope(tenant.membership?.permissions, PERMISSIONS.questionView);
  const paperScope = tenant.user.isPlatformAdmin
    ? "ALL"
    : permissionScope(tenant.membership?.permissions, PERMISSIONS.paperView);
  const ownQuestionsOnly = questionScope === "OWN" || questionScope === "ASSIGNED";
  const ownPapersOnly = paperScope === "OWN" || paperScope === "ASSIGNED";
  const questionWhere = {
    institutionId,
    deletedAt: null,
    ...(ownQuestionsOnly ? { createdById: tenant.user.id } : {}),
  };
  const paperWhere = {
    institutionId,
    deletedAt: null,
    ...(ownPapersOnly ? { createdById: tenant.user.id } : {}),
  };

  const [
    questionCount,
    paperQuestionCount,
    completedExams,
    recentQuestions,
    recentExams,
    totalPapers,
    pendingPapers,
    finalisedPapers,
    teamCount,
  ] = await Promise.all([
    db.question.count({ where: questionWhere }),
    db.paperItem.count({
      where: { paper: { is: paperWhere } },
    }),
    db.exam.count({
      where: { institutionId, status: "COMPLETED", deletedAt: null },
    }),
    db.question.findMany({
      where: questionWhere,
      orderBy: { createdAt: "desc" },
      take: 3,
      select: {
        id: true,
        type: true,
        payload: true,
        class: { select: { name: true } },
        subject: { select: { name: true } },
      },
    }),
    db.exam.findMany({
      where: { institutionId, deletedAt: null },
      orderBy: { createdAt: "desc" },
      take: 3,
      select: {
        id: true,
        name: true,
        _count: { select: { slots: true, papers: true } },
      },
    }),
    db.paper.count({ where: paperWhere }),
    db.paper.count({
      where: { ...paperWhere, status: { in: ["DRAFT", "IN_PROGRESS"] } },
    }),
    db.paper.count({
      where: { ...paperWhere, status: "FINALIZED" },
    }),
    db.membership.count({
      where: { institutionId, status: "ACTIVE" },
    }),
  ]);

  const permissions = tenant.membership?.permissions;
  const can = (key: (typeof PERMISSIONS)[keyof typeof PERMISSIONS]) =>
    tenant.user.isPlatformAdmin || hasPermission(permissions, key);

  const onboardingSteps: OnboardingStep[] = [];
  if (can(PERMISSIONS.questionCreate)) {
    onboardingSteps.push({
      title: t("Add your first question"),
      description: t(
        "Build the question bank your teachers will draw from — with text, images or both.",
      ),
      href: "/add",
      cta: t("Add question"),
      done: questionCount > 0,
    });
  }
  if (can(PERMISSIONS.examCreate)) {
    onboardingSteps.push({
      title: t("Create an exam"),
      description: t(
        "Group your papers under one exam so progress is tracked in one place.",
      ),
      href: "/exams",
      cta: t("Create exam"),
      done: recentExams.length > 0,
    });
  }
  if (can(PERMISSIONS.paperCreate)) {
    onboardingSteps.push({
      title: t("Build a paper"),
      description: t(
        "Pick questions from the library, arrange the sections and finalise the paper.",
      ),
      href: "/papers",
      cta: t("Build paper"),
      done: totalPapers > 0,
    });
  }
  if (can(PERMISSIONS.staffManage)) {
    onboardingSteps.push({
      title: t("Invite your team"),
      description: t(
        "Add teachers with the permissions each of them needs — nobody sees more than required.",
      ),
      href: "/settings/team",
      cta: t("Invite staff"),
      done: teamCount > 1,
    });
  }

  const onboardingDismissed =
    (await cookies()).get("qp.onboarding.dismissed")?.value === "1";
  const showOnboarding =
    !onboardingDismissed &&
    onboardingSteps.length > 0 &&
    onboardingSteps.some((step) => !step.done);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Dashboard")}
        description={t(
          "{institution} at a glance — questions, exams and paper progress.",
          { institution: tenant.institution.name },
        )}
      />

      {query.denied ? (
        <div className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {t(
            "You do not have access to that page. Ask an institution admin if you need it.",
          )}
        </div>
      ) : null}

      {showOnboarding ? <OnboardingChecklist steps={onboardingSteps} /> : null}

      <div className="grid gap-4 md:grid-cols-3">
        <StatCard
          label={t("Questions created")}
          value={questionCount}
          icon={<FileQuestion />}
        />
        <StatCard
          label={t("Questions added to papers")}
          value={paperQuestionCount}
          icon={<FilePlus2 />}
        />
        <StatCard
          label={t("Completed exams")}
          value={completedExams}
          icon={<FileCheck2 />}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <LinkListCard
          title={t("Recent Questions")}
          href="/library"
          items={recentQuestions.map((question) => ({
            label: payloadExcerpt(
              (question.payload as QuestionPayload),
              30,
            ),
            badge: true,
            value: `${question.class.name} · ${
              question.type === "MCQ" || question.type === "CQ"
                ? t(question.type)
                : question.type
            }`,
          }))}
          emptyLabel={t("No questions in your library yet.")}
        />
        <LinkListCard
          title={t("Exam Progress")}
          href="/exams"
          items={recentExams.map((exam) => ({
            label: exam.name,
            progress:
              exam._count.slots > 0
                ? Math.round((exam._count.papers / exam._count.slots) * 100)
                : 0,
            value: t("{papers}/{slots} papers", {
              papers: exam._count.papers,
              slots: exam._count.slots,
            }),
          }))}
          emptyLabel={t("No exams yet. Your latest exam will appear here.")}
        />
        <LinkListCard
          title={t("Paper Status")}
          href="/papers"
          segments={
            totalPapers > 0
              ? [
                  { value: pendingPapers, className: "bg-amber-500" },
                  { value: finalisedPapers, className: "bg-[#2f6f18]" },
                ]
              : undefined
          }
          items={[
            {
              label: t("Total papers"),
              value: totalPapers,
              dotClassName: "bg-slate-400",
            },
            {
              label: t("Pending"),
              value: pendingPapers,
              dotClassName: "bg-amber-500",
            },
            {
              label: t("Finalised"),
              value: finalisedPapers,
              dotClassName: "bg-[#2f6f18]",
            },
          ]}
          emptyLabel={t("No papers yet.")}
        />
      </div>
    </div>
  );
}
