export class TenantIsolationError extends Error {
  constructor() {
    super("Cross-tenant access denied.");
    this.name = "TenantIsolationError";
  }
}

export type TenantScopedRecord = { institutionId: string | null };

/** Where clause for records owned exclusively by an institution. */
export function tenantWhere(institutionId: string) {
  return { institutionId };
}

/** Where clause for global records plus the institution's own copies. */
export function tenantOrGlobalWhere(institutionId: string) {
  return {
    OR: [{ institutionId: null }, { institutionId }],
  };
}

export function assertTenantOwned<T extends TenantScopedRecord>(
  record: T | null | undefined,
  institutionId: string,
): T {
  if (!record || record.institutionId !== institutionId) {
    throw new TenantIsolationError();
  }
  return record;
}

export function assertSameInstitution(
  recordInstitutionId: string | null,
  tenantInstitutionId: string,
) {
  if (recordInstitutionId !== tenantInstitutionId) {
    throw new TenantIsolationError();
  }
}
