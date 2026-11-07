import { headers } from "next/headers";
import { db } from "@/lib/db";
import { logger } from "@/lib/logger";

type AuditInput = {
  action: string;
  entityType: string;
  entityId?: string | null;
  institutionId?: string | null;
  actorId?: string | null;
  metadata?: Record<string, unknown>;
};

export async function recordAudit(input: AuditInput) {
  try {
    const requestHeaders = await headers();
    await db.auditLog.create({
      data: {
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        institutionId: input.institutionId ?? null,
        actorId: input.actorId ?? null,
        metadata: (input.metadata ?? {}) as object,
        ip:
          requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ??
          requestHeaders.get("x-real-ip"),
        userAgent: requestHeaders.get("user-agent"),
      },
    });
  } catch (error) {
    logger.error("audit.write_failed", error, {
      action: input.action,
      entityType: input.entityType,
    });
  }
}
