import type { Metadata } from "next";
import { cookies } from "next/headers";
import { LinkListCard } from "@/components/link-list-card";
import { StatCard } from "@/components/stat-card";
import { PageHeader } from "@/components/ui/page-header";
import { db } from "@/lib/db";
import {
  PERMISSIONS,
  hasPermission,
  permissionScope,
} from "@/lib/permissions";
import { questionExcerpt, type QuestionPayload } from "@/lib/questions";
import { requireTenant } from "@/lib/tenant";
import {
  OnboardingChecklist,
  type OnboardingStep,
} from "./onboarding-checklist";

export const metadata: Metadata = {
  title: "Home",
};

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireTenant();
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
      title: "Add your first question",
      description:
        "Build the question bank your teachers will draw from — with text, images or both.",
      href: "/add",
      cta: "Add question",
      done: questionCount > 0,
    });
  }
  if (can(PERMISSIONS.examCreate)) {
    onboardingSteps.push({
      title: "Create an exam",
      description:
        "Group your papers under one exam so progress is tracked in one place.",
      href: "/exams",
      cta: "Create exam",
      done: recentExams.length > 0,
    });
  }
  if (can(PERMISSIONS.paperCreate)) {
    onboardingSteps.push({
      title: "Build a paper",
      description:
        "Pick questions from the library, arrange the sections and finalise the paper.",
      href: "/papers",
      cta: "Build paper",
      done: totalPapers > 0,
    });
  }
  if (can(PERMISSIONS.staffManage)) {
    onboardingSteps.push({
      title: "Invite your team",
      description:
        "Add teachers with the permissions each of them needs — nobody sees more than required.",
      href: "/settings/team",
      cta: "Invite staff",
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
        title="Dashboard"
        description={`${tenant.institution.name} at a glance — questions, exams and paper progress.`}
      />

      {query.denied ? (
        <div className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive">
          You do not have access to that page. Ask an institution admin if you
          need it.
        </div>
      ) : null}

      {showOnboarding ? <OnboardingChecklist steps={onboardingSteps} /> : null}

      <div className="grid gap-6 md:grid-cols-3">
        <StatCard label="Questions created" value={questionCount} />
        <StatCard
          label="Questions added to papers"
          value={paperQuestionCount}
        />
        <StatCard label="Completed exams" value={completedExams} />
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <LinkListCard
          title="Recent Questions"
          href="/library"
          items={recentQuestions.map((question) => ({
            label: questionExcerpt(
              (question.payload as QuestionPayload).stem ?? "",
              30,
            ),
            value: `${question.class.name} · ${question.type}`,
          }))}
          emptyLabel="No questions in your library yet."
        />
        <LinkListCard
          title="Exam Progress"
          href="/exams"
          items={recentExams.map((exam) => ({
            label: exam.name,
            value: `${exam._count.papers}/${exam._count.slots} papers`,
          }))}
          emptyLabel="No exams yet. Your latest exam will appear here."
        />
        <LinkListCard
          title="Paper Status"
          href="/papers"
          items={[
            { label: "Total papers", value: totalPapers },
            { label: "Pending", value: pendingPapers },
            { label: "Finalised", value: finalisedPapers },
          ]}
          emptyLabel="No papers yet."
        />
      </div>
    </div>
  );
}
