import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";
import { getT } from "@/i18n/server";
import { loadPlanPricingConfig } from "@/lib/plan-pricing-server";
import { PricingMatrixEditor } from "./pricing-matrix-editor";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Plans") };
}

export default async function PlansPage() {
  const [t, pricingConfig] = await Promise.all([
    getT(),
    loadPlanPricingConfig(),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Plans")}
        description={t(
          "Configure bundle prices, yearly paper & scan limits (leave blank for unlimited), Result Card fee, and pay-per-class/subject/set rates.",
        )}
      />

      <PricingMatrixEditor initialConfig={pricingConfig} />
    </div>
  );
}
