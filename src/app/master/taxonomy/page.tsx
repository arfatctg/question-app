import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";
import { ClassesTab } from "./classes-tab";
import { CurriculumTab } from "./curriculum-tab";
import { ExamTypesTab } from "./exam-types-tab";
import { SubjectsTab } from "./subjects-tab";

export const metadata: Metadata = {
  title: "Taxonomy",
};

const TABS = [
  { key: "classes", label: "Classes" },
  { key: "subjects", label: "Subjects" },
  { key: "exam-types", label: "Exam types" },
  { key: "curriculum", label: "Chapters & lessons" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

export default async function TaxonomyPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; classId?: string; subjectId?: string }>;
}) {
  const { tab, classId, subjectId } = await searchParams;
  const activeTab: TabKey = TABS.some((item) => item.key === tab)
    ? (tab as TabKey)
    : "classes";

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Taxonomy"
        description="The shared class, subject, chapter and lesson structure every institution builds on."
      />

      <nav
        aria-label="Taxonomy sections"
        className="flex flex-wrap gap-1 rounded-full bg-surface p-1"
      >
        {TABS.map((item) => {
          const isActive = item.key === activeTab;
          return (
            <Link
              key={item.key}
              href={`/master/taxonomy?tab=${item.key}`}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "rounded-full px-4 py-2 text-sm transition",
                isActive
                  ? "bg-white font-medium text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </Link>
          );
        })}
      </nav>

      {activeTab === "classes" ? <ClassesTab /> : null}
      {activeTab === "subjects" ? <SubjectsTab /> : null}
      {activeTab === "exam-types" ? <ExamTypesTab /> : null}
      {activeTab === "curriculum" ? (
        <CurriculumTab classId={classId} subjectId={subjectId} />
      ) : null}
    </div>
  );
}
