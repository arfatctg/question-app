import type { DefaultSession } from "next-auth";
import type { PlatformAccess, SessionMembership } from "@/lib/auth-types";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      locale: string | null;
      isPlatformAdmin: boolean;
      platformAccess: PlatformAccess | null;
    } & DefaultSession["user"];
    memberships: SessionMembership[];
  }

  interface User {
    locale?: string | null;
    isPlatformAdmin?: boolean;
    platformAccess?: PlatformAccess | null;
    memberships?: SessionMembership[];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    locale?: string | null;
    isPlatformAdmin?: boolean;
    platformAccess?: PlatformAccess | null;
    memberships?: SessionMembership[];
  }
}
