import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { db } from "@/lib/db";
import { dateTimeFormat } from "@/lib/master-labels";

function readableAction(action: string) {
  const [area, ...rest] = action.split(".");
  const verb = rest.join(" ").replaceAll("_", " ");
  return { area, verb: verb || action };
}

export async function AuditTab({ institutionId }: { institutionId: string }) {
  const entries = await db.auditLog.findMany({
    where: { institutionId },
    orderBy: { createdAt: "desc" },
    take: 40,
    select: {
      id: true,
      action: true,
      entityType: true,
      entityId: true,
      createdAt: true,
      actor: { select: { name: true, email: true } },
    },
  });

  return (
    <Card className="gap-3 p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-medium">Activity</h2>
        <p className="text-sm text-muted-foreground">
          Latest {entries.length} record{entries.length === 1 ? "" : "s"} for this
          institution.
        </p>
      </div>

      {entries.length === 0 ? (
        <p className="py-6 text-sm text-muted-foreground">
          No activity recorded yet. Profile edits, subscription changes and staff
          invitations all land here.
        </p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead>When</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Entity</TableHead>
              <TableHead>By</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {entries.map((entry) => {
              const { area, verb } = readableAction(entry.action);
              return (
                <TableRow key={entry.id}>
                  <TableCell className="text-xs whitespace-nowrap">
                    {dateTimeFormat.format(entry.createdAt)}
                  </TableCell>
                  <TableCell>
                    <p className="text-sm font-medium capitalize">{verb}</p>
                    <p className="text-xs text-muted-foreground">{area}</p>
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
                    {entry.actor ? (
                      <>
                        <p>{entry.actor.name ?? "—"}</p>
                        <p className="text-muted-foreground">{entry.actor.email}</p>
                      </>
                    ) : (
                      <span className="text-muted-foreground">System</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}
    </Card>
  );
}
