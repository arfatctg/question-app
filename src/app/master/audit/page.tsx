import type { Metadata } from "next";
import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { ChevronLeft, ChevronRight, Search, ScrollText, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { formatDateTime } from "@/i18n/format";
import { getLocale, getT } from "@/i18n/server";
import { db } from "@/lib/db";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getT();
  return { title: t("Audit Log") };
}

const PAGE_SIZE = 50;

function readableAction(action: string) {
  const [area, ...rest] = action.split(".");
  const verb = rest.join(" ").replaceAll("_", " ");
  return { area, verb: verb || action };
}

export default async function AuditPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; area?: string; page?: string }>;
}) {
  const t = await getT();
  const locale = await getLocale();
  const params = await searchParams;
  const q = params.q?.trim() ?? "";
  const area = params.area?.trim() ?? "";

  const where: Prisma.AuditLogWhereInput = {};
  if (area) where.action = { startsWith: `${area}.` };
  if (q) {
    where.OR = [
      { action: { contains: q, mode: "insensitive" } },
      { entityType: { contains: q, mode: "insensitive" } },
      { entityId: { contains: q, mode: "insensitive" } },
      { actor: { name: { contains: q, mode: "insensitive" } } },
      { actor: { email: { contains: q, mode: "insensitive" } } },
    ];
  }

  const [total, actionRows] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({ select: { action: true }, distinct: ["action"] }),
  ]);

  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const requestedPage = Number.parseInt(params.page ?? "1", 10);
  const page = Number.isFinite(requestedPage)
    ? Math.min(Math.max(requestedPage, 1), pageCount)
    : 1;

  const entries = await db.auditLog.findMany({
    where,
    orderBy: { createdAt: "desc" },
    skip: (page - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
    select: {
      id: true,
      action: true,
      entityType: true,
      entityId: true,
      createdAt: true,
      ip: true,
      actor: { select: { name: true, email: true } },
      institution: { select: { id: true, name: true } },
    },
  });

  const areas = Array.from(
    new Set(actionRows.map((row) => row.action.split(".")[0])),
  ).sort();

  const filtered = Boolean(q || area);
  const linkFor = (nextPage: number) => {
    const search = new URLSearchParams();
    if (q) search.set("q", q);
    if (area) search.set("area", area);
    if (nextPage > 1) search.set("page", String(nextPage));
    const query = search.toString();
    return query ? `/master/audit?${query}` : "/master/audit";
  };

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t("Audit log")}
        description={t("Every sensitive action taken on the platform, newest first.")}
        actions={
          <Badge variant="outline">
            {t.plural(total, {
              one: "{count} entry",
              other: "{count} entries",
            })}
          </Badge>
        }
      />

      <form
        method="get"
        action="/master/audit"
        className="flex flex-wrap items-end gap-2"
      >
        <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs text-muted-foreground">
          {t("Search")}
          <div className="relative">
            <Search className="absolute top-1/2 left-4 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              name="q"
              defaultValue={q}
              placeholder={t("Action, entity, person or email")}
              className="pl-10"
            />
          </div>
        </label>
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          {t("Area")}
          <select
            name="area"
            defaultValue={area}
            className="h-11 rounded-full border border-border bg-surface px-4 text-sm text-foreground"
          >
            <option value="">{t("All areas")}</option>
            {areas.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="outline">
          {t("Filter")}
        </Button>
        {filtered ? (
          <Button variant="ghost" asChild>
            <Link href="/master/audit">
              <X />
              {t("Clear")}
            </Link>
          </Button>
        ) : null}
      </form>

      {entries.length === 0 ? (
        <EmptyState
          icon={ScrollText}
          title={filtered ? t("No matching entries") : t("No audit entries yet")}
          description={
            filtered
              ? t("Try a different search term or area.")
              : t("Institution changes, role updates and payment approvals will be recorded here.")
          }
        />
      ) : (
        <>
          <Card className="p-0">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>{t("When")}</TableHead>
                  <TableHead>{t("Action")}</TableHead>
                  <TableHead>{t("Entity")}</TableHead>
                  <TableHead>{t("Institution")}</TableHead>
                  <TableHead>{t("By")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map((entry) => {
                  const { area: entryArea, verb } = readableAction(entry.action);
                  return (
                    <TableRow key={entry.id}>
                      <TableCell className="text-xs whitespace-nowrap">
                        {formatDateTime(locale, entry.createdAt)}
                      </TableCell>
                      <TableCell>
                        <p className="text-sm font-medium capitalize">{verb}</p>
                        <p className="text-xs text-muted-foreground">{entryArea}</p>
                      </TableCell>
                      <TableCell className="text-xs">
                        <p>{entry.entityType}</p>
                        {entry.entityId ? (
                          <p className="max-w-40 truncate text-muted-foreground">
                            {entry.entityId}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-xs">
                        {entry.institution ? (
                          <Link
                            href={`/master/institutions/${entry.institution.id}`}
                            className="hover:text-brand hover:underline"
                          >
                            {entry.institution.name}
                          </Link>
                        ) : (
                          <span className="text-muted-foreground">{t("Platform")}</span>
                        )}
                      </TableCell>
                      <TableCell className="text-xs">
                        {entry.actor ? (
                          <>
                            <p>{entry.actor.name || "—"}</p>
                            <p className="max-w-48 truncate text-muted-foreground">
                              {entry.actor.email}
                            </p>
                          </>
                        ) : (
                          <span className="text-muted-foreground">{t("System")}</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </Card>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground tabular-nums">
              {t("Page {page} of {pageCount}", { page, pageCount })}
            </p>
            <div className="flex items-center gap-2">
              {page > 1 ? (
                <Button variant="outline" size="sm" asChild>
                  <Link href={linkFor(page - 1)}>
                    <ChevronLeft />
                    {t("Previous")}
                  </Link>
                </Button>
              ) : (
                <Button variant="outline" size="sm" disabled>
                  <ChevronLeft />
                  {t("Previous")}
                </Button>
              )}
              {page < pageCount ? (
                <Button variant="outline" size="sm" asChild>
                  <Link href={linkFor(page + 1)}>
                    {t("Next")}
                    <ChevronRight />
                  </Link>
                </Button>
              ) : (
                <Button variant="outline" size="sm" disabled>
                  {t("Next")}
                  <ChevronRight />
                </Button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
