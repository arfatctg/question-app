import type { DefaultSession } from "next-auth";
import type { PlatformAccess, SessionMembership } from "@/lib/auth-types";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      isPlatformAdmin: boolean;
      platformAccess: PlatformAccess | null;
    } & DefaultSession["user"];
    memberships: SessionMembership[];
  }

  interface User {
    isPlatformAdmin?: boolean;
    platformAccess?: PlatformAccess | null;
    memberships?: SessionMembership[];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id?: string;
    isPlatformAdmin?: boolean;
    platformAccess?: PlatformAccess | null;
    memberships?: SessionMembership[];
  }
}
