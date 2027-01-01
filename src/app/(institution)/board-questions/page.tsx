import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getT } from "@/i18n/server";
import {
  getBoardFacets,
  listBoardPaperSets,
  listBoardQuestions,
  listTestPaperSets,
  parseBoardFilters,
} from "@/lib/board-question-queries";
import { PERMISSIONS } from "@/lib/permissions";
import { loadActiveSectionTypes } from "@/lib/section-types";
import { getSubscriptionClassScope } from "@/lib/subscription-access";
import { can, requireTenant } from "@/lib/tenant";
import { BoardQuestionsWorkspace } from "./board-questions-workspace";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Board Questions") };
}

export default async function BoardQuestionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const tenant = await requireTenant();
  if (
    !can(tenant, PERMISSIONS.libraryView) &&
    !can(tenant, PERMISSIONS.questionView)
  ) {
    redirect("/home?denied=1");
  }

  const params = await searchParams;
  const initialFilters = parseBoardFilters(params);
  const initialTab: "papers" | "test_papers" | "questions" =
    typeof params.tab === "string" && params.tab === "questions"
      ? "questions"
      : typeof params.tab === "string" && params.tab === "test_papers"
        ? "test_papers"
        : "papers";
  const enabledLevels = tenant.institution.enabledClassLevels;

  const [facets, initialPapersPage, initialTestPapersPage, initialQuestions, sectionTypes, planScope] =
    await Promise.all([
      getBoardFacets(enabledLevels),
      listBoardPaperSets({
        enabledClassLevels: enabledLevels,
        filters: initialFilters,
      }),
      listTestPaperSets({
        enabledClassLevels: enabledLevels,
        filters: initialFilters,
      }),
      listBoardQuestions({
        enabledClassLevels: enabledLevels,
        filters: initialFilters,
      }),
      loadActiveSectionTypes(),
      getSubscriptionClassScope(tenant.institution.id),
    ]);

  return (
    <BoardQuestionsWorkspace
      facets={facets}
      planScope={planScope}
      initialTab={initialTab}
      initialFilters={initialFilters}
      initialPapers={initialPapersPage}
      initialTestPapers={initialTestPapersPage}
      initialQuestions={initialQuestions}
      sectionTypes={sectionTypes.map((st) => ({
        key: st.key,
        label: st.label,
        labelBn: st.labelBn,
      }))}
      canAddToPaper={
        can(tenant, PERMISSIONS.paperCreate) ||
        can(tenant, PERMISSIONS.paperUpdate)
      }
      canCreatePaper={can(tenant, PERMISSIONS.paperCreate)}
    />
  );
}
