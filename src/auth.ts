import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import { compare } from "bcryptjs";
import { verifySync } from "otplib";
import { z } from "zod";
import type { PlatformAccess, SessionMembership } from "@/lib/auth-types";
import { db } from "@/lib/db";
import { DUMMY_PASSWORD_HASH } from "@/lib/password";

const credentialsSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
  totp: z.string().trim().max(10).optional(),
});

class TwoFactorRequired extends CredentialsSignin {
  override code = "2fa_required";
}

class InvalidTwoFactorCode extends CredentialsSignin {
  override code = "2fa_invalid";
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  trustHost: true,
  session: {
    strategy: "jwt",
    maxAge: 60 * 60 * 12,
  },
  pages: {
    signIn: "/login",
  },
  providers: [
    Credentials({
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
        totp: { label: "Two-factor code", type: "text" },
      },
      async authorize(raw) {
        const parsed = credentialsSchema.safeParse(raw);
        if (!parsed.success) return null;

        const { email, password, totp } = parsed.data;
        const user = await db.user.findUnique({
          where: { email },
          include: {
            platformRole: {
              include: {
                permissions: { include: { permission: true } },
              },
            },
            memberships: {
              where: { status: "ACTIVE" },
              include: {
                institution: {
                  select: {
                    id: true,
                    name: true,
                    slug: true,
                    status: true,
                    deletedAt: true,
                  },
                },
                role: {
                  include: {
                    permissions: { include: { permission: true } },
                  },
                },
              },
            },
          },
        });

        if (!user?.passwordHash || user.status !== "ACTIVE") {
          await compare(password, DUMMY_PASSWORD_HASH);
          return null;
        }

        const passwordMatches = await compare(password, user.passwordHash);
        if (!passwordMatches) return null;

        if (user.twoFactorEnabled) {
          if (!totp) throw new TwoFactorRequired();
          const valid =
            Boolean(user.twoFactorSecret) &&
            verifySync({
              token: totp,
              secret: user.twoFactorSecret!,
              epochTolerance: 30,
            }).valid;
          if (!valid) throw new InvalidTwoFactorCode();
        }

        const memberships: SessionMembership[] = user.memberships
          .filter(
            (membership) =>
              membership.institution.status === "ACTIVE" &&
              membership.institution.deletedAt === null,
          )
          .map((membership) => ({
            id: membership.id,
            institutionId: membership.institutionId,
            institutionName: membership.institution.name,
            institutionSlug: membership.institution.slug,
            roleKey: membership.role?.key ?? null,
            roleName: membership.role?.name ?? null,
            permissions: Object.fromEntries(
              (membership.role?.permissions ?? []).map((entry) => [
                entry.permission.key,
                entry.scope,
              ]),
            ),
          }));

        const platformAccess: PlatformAccess | null = user.platformRole
          ? {
              roleId: user.platformRole.id,
              roleKey: user.platformRole.key,
              roleName: user.platformRole.name,
              permissions: Object.fromEntries(
                user.platformRole.permissions.map((entry) => [
                  entry.permission.key,
                  entry.scope,
                ]),
              ),
            }
          : null;

        await db.user.update({
          where: { id: user.id },
          data: { lastLoginAt: new Date() },
        });

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          image: user.image,
          locale: user.locale,
          isPlatformAdmin: user.isPlatformAdmin,
          platformAccess,
          memberships,
        };
      },
    }),
  ],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.locale = user.locale ?? null;
        token.isPlatformAdmin = user.isPlatformAdmin ?? false;
        token.platformAccess = user.platformAccess ?? null;
        token.memberships = user.memberships ?? [];
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.id ?? token.sub ?? "";
      session.user.locale = token.locale ?? null;
      session.user.isPlatformAdmin = token.isPlatformAdmin ?? false;
      session.user.platformAccess = token.platformAccess ?? null;
      session.memberships = token.memberships ?? [];
      return session;
    },
  },
});
