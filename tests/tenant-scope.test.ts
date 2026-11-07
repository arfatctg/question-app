import { describe, expect, it } from "vitest";
import {
  assertSameInstitution,
  assertTenantOwned,
  TenantIsolationError,
  tenantOrGlobalWhere,
  tenantWhere,
} from "@/lib/tenant-scope";

const SCHOOL_A = "institution_a";
const SCHOOL_B = "institution_b";

describe("tenantWhere", () => {
  it("scopes a query to a single institution", () => {
    expect(tenantWhere(SCHOOL_A)).toEqual({ institutionId: SCHOOL_A });
  });
});

describe("tenantOrGlobalWhere", () => {
  it("allows global records and the institution's own records", () => {
    expect(tenantOrGlobalWhere(SCHOOL_A)).toEqual({
      OR: [{ institutionId: null }, { institutionId: SCHOOL_A }],
    });
  });

  it("never exposes another institution's records", () => {
    const clause = tenantOrGlobalWhere(SCHOOL_A);
    const allowed = clause.OR.map((entry) => entry.institutionId);

    expect(allowed).not.toContain(SCHOOL_B);
  });
});

describe("assertTenantOwned", () => {
  it("returns records owned by the tenant", () => {
    const record = { id: "q1", institutionId: SCHOOL_A };

    expect(assertTenantOwned(record, SCHOOL_A)).toBe(record);
  });

  it("throws for another institution's record", () => {
    expect(() =>
      assertTenantOwned({ id: "q1", institutionId: SCHOOL_B }, SCHOOL_A),
    ).toThrow(TenantIsolationError);
  });

  it("throws for global records", () => {
    expect(() =>
      assertTenantOwned({ id: "q1", institutionId: null }, SCHOOL_A),
    ).toThrow(TenantIsolationError);
  });

  it("throws when the record was not found", () => {
    expect(() => assertTenantOwned(null, SCHOOL_A)).toThrow(
      TenantIsolationError,
    );
  });
});

describe("assertSameInstitution", () => {
  it("accepts the tenant's own institution id", () => {
    expect(() => assertSameInstitution(SCHOOL_A, SCHOOL_A)).not.toThrow();
  });

  it("rejects a different institution id", () => {
    expect(() => assertSameInstitution(SCHOOL_B, SCHOOL_A)).toThrow(
      TenantIsolationError,
    );
  });

  it("rejects a missing institution id", () => {
    expect(() => assertSameInstitution(null, SCHOOL_A)).toThrow(
      TenantIsolationError,
    );
  });
});
