import { notFound } from "next/navigation";
import { getBooksEnabled } from "@/lib/platform-settings";

/** Textbooks are parked until the master turns them back on in Settings. */
export default async function InstitutionBooksLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!(await getBooksEnabled())) notFound();
  return children;
}
