import { db } from "@/lib/db";
import { ThemeCard } from "./theme-card";

export async function ThemeTab({
  institutionId,
  institutionName,
}: {
  institutionId: string;
  institutionName: string;
}) {
  const institution = await db.institution.findUnique({
    where: { id: institutionId },
    select: { brandColor: true, logoUrl: true },
  });

  if (!institution) return null;

  return (
    <ThemeCard
      institutionId={institutionId}
      institutionName={institutionName}
      brandColor={institution.brandColor}
      logoUrl={institution.logoUrl}
    />
  );
}
