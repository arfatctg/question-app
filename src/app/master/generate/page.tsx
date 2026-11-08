import type { Metadata } from "next";
import Link from "next/link";
import { BookOpen } from "lucide-react";
import { GeneratePanel } from "@/components/generation/generate-panel";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { startGeneration } from "@/lib/generation-actions";
import { listRecentGenerations } from "@/lib/generation-history";
import { PERMISSIONS } from "@/lib/permissions";
import { requireMasterAccess } from "@/lib/session";

export const metadata: Metadata = {
  title: "Generate questions",
};

export default async function MasterGeneratePage() {
  await requireMasterAccess(PERMISSIONS.questionGenerate);
  const recent = await listRecentGenerations(null);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Generate questions"
        description="Pick a class, subject and chapters from the published books. The AI writes new questions from that text; you review and edit every one before it enters the global bank."
        actions={
          <Button asChild variant="outline">
            <Link href="/master/questions">
              <BookOpen />
              Question bank
            </Link>
          </Button>
        }
      />

      <GeneratePanel
        sourcesUrl="/api/master/generate/sources"
        action={startGeneration}
        reviewBase="/master/generate"
        quota={null}
        recent={recent}
      />
    </div>
  );
}
