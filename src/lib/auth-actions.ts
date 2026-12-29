"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { AuthError } from "next-auth";
import { generateSecret, generateURI, verifySync } from "otplib";
import QRCode from "qrcode";
import { z } from "zod";
import { auth, signIn as authSignIn, signOut } from "@/auth";
import { isLocale } from "@/i18n/locales";
import { getT, writeLocaleCookie } from "@/i18n/server";
import type { Translate } from "@/i18n/translate";
import { recordAudit } from "@/lib/audit";
import { getBranding } from "@/lib/branding";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { ActionState } from "@/lib/form-state";
import {
  buildInstitutionWelcomeEmail,
  buildMasterNewInstitutionAlertEmail,
  buildPasswordResetEmail,
  buildTeamInviteEmail,
} from "@/lib/email-templates";
import { getPlatformSupportEmail, sendMail } from "@/lib/mailer";
import { getDefaultLocale } from "@/lib/platform-settings";
import { hashPassword, passwordSchema, verifyPassword } from "@/lib/password";
import {
  createOpaqueToken,
  hashOpaqueToken,
} from "@/lib/tokens";
import {
  ACTIVE_INSTITUTION_COOKIE,
  SUPPORT_INSTITUTION_COOKIE,
  can,
  getTenantContext,
} from "@/lib/tenant";
import { PERMISSIONS } from "@/lib/permissions";
import { staffCapacity } from "@/lib/quota";

const emailSchema = z.string().trim().toLowerCase().email();

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password."),
  totp: z.string().trim().optional(),
});

const resetSchema = z
  .object({
    token: z.string().min(1),
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((value) => value.password === value.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

const inviteSchema = z.object({
  email: emailSchema,
  roleKey: z.enum(["school_admin", "teacher"]),
});

const inviteAcceptSchema = z
  .object({
    token: z.string().min(1),
    name: z.string().trim().min(2, "Enter your full name.").max(120),
    password: z.string().optional(),
    confirmPassword: z.string().optional(),
  })
  .refine(
    (value) =>
      !value.password || value.password === value.confirmPassword,
    { message: "Passwords do not match.", path: ["confirmPassword"] },
  );

const INSTITUTION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure: process.env.NODE_ENV === "production",
  maxAge: 60 * 60 * 24 * 365,
};

function safePath(value: FormDataEntryValue | null) {
  if (typeof value !== "string") return null;
  if (!value.startsWith("/") || value.startsWith("//")) return null;
  return value;
}

function field(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function signInFailure(t: Translate, code: unknown): ActionState {
  if (code === "2fa_required" || code === "2fa_invalid") {
    return {
      error:
        code === "2fa_required"
          ? t("Enter the 6-digit code from your authenticator app.")
          : t("That code is not valid. Try the next one."),
      requires2fa: true,
    };
  }
  return { error: t("Email or password is incorrect.") };
}

export async function authenticate(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const parsed = loginSchema.safeParse({
    email: field(formData, "email"),
    password: field(formData, "password"),
    totp: field(formData, "totp").trim() || undefined,
  });

  if (!parsed.success) {
    return { error: t("Enter a valid email and password.") };
  }

  const { email, password, totp } = parsed.data;

  let result: string;
  try {
    result = await authSignIn("credentials", {
      email,
      password,
      totp: totp ?? "",
      redirect: false,
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return signInFailure(t, (error as { code?: unknown }).code);
    }
    throw error;
  }

  const resultUrl = new URL(result, env().APP_URL);
  const errorCode = resultUrl.searchParams.get("error");
  if (errorCode) {
    return signInFailure(t, resultUrl.searchParams.get("code"));
  }

  const user = await db.user.findUnique({
    where: { email },
    select: {
      id: true,
      locale: true,
      isPlatformAdmin: true,
      platformRoleId: true,
      _count: {
        select: { memberships: { where: { status: "ACTIVE" } } },
      },
    },
  });

  if (!user) {
    return { error: t("Email or password is incorrect.") };
  }

  // The account's own choice wins, so a shared browser never carries the
  // previous person's language into this session.
  await writeLocaleCookie(
    isLocale(user.locale) ? user.locale : await getDefaultLocale(),
  );

  await recordAudit({
    action: "auth.sign_in",
    entityType: "User",
    entityId: user.id,
    actorId: user.id,
  });

  const requested = safePath(formData.get("callbackUrl"));
  if (requested) redirect(requested);
  if (user.isPlatformAdmin || user.platformRoleId) redirect("/master");
  if (user._count.memberships > 0) redirect("/home");
  redirect("/no-access");
}

export async function signOutAction() {
  await signOut({ redirectTo: "/login" });
}

export async function requestPasswordReset(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const parsed = emailSchema.safeParse(field(formData, "email"));
  if (!parsed.success) {
    return { error: t("Enter a valid email address.") };
  }

  const email = parsed.data;
  const user = await db.user.findUnique({
    where: { email },
    select: { id: true, name: true },
  });

  if (user) {
    const token = createOpaqueToken();
    await db.$transaction([
      db.passwordResetToken.updateMany({
        where: { userId: user.id, usedAt: null },
        data: { usedAt: new Date() },
      }),
      db.passwordResetToken.create({
        data: {
          userId: user.id,
          tokenHash: hashOpaqueToken(token),
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      }),
    ]);

    const resetUrl = `${env().APP_URL}/reset-password?token=${token}`;
    const resetEmail = await buildPasswordResetEmail({
      name: user.name,
      resetUrl,
    });
    await sendMail({
      to: email,
      subject: resetEmail.subject,
      text: resetEmail.text,
      html: resetEmail.html,
      template: "password_reset",
    });

    await recordAudit({
      action: "auth.password_reset_requested",
      entityType: "User",
      entityId: user.id,
      actorId: user.id,
    });
  }

  return {
    success: t(
      "If an account exists for that email, a password reset link has been sent.",
    ),
  };
}

export async function resetPassword(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const parsed = resetSchema.safeParse({
    token: field(formData, "token"),
    password: field(formData, "password"),
    confirmPassword: field(formData, "confirmPassword"),
  });

  if (!parsed.success) {
    return {
      error: t.text(
        parsed.error.issues[0]?.message ?? "Check the form and try again.",
      ),
    };
  }

  const record = await db.passwordResetToken.findUnique({
    where: { tokenHash: hashOpaqueToken(parsed.data.token) },
    include: { user: { select: { id: true } } },
  });

  if (!record || record.usedAt || record.expiresAt < new Date()) {
    return { error: t("This reset link is invalid or has expired.") };
  }

  const passwordHash = await hashPassword(parsed.data.password);

  await db.$transaction([
    db.user.update({
      where: { id: record.userId },
      data: { passwordHash },
    }),
    db.passwordResetToken.update({
      where: { id: record.id },
      data: { usedAt: new Date() },
    }),
    db.passwordResetToken.updateMany({
      where: { userId: record.userId, usedAt: null },
      data: { usedAt: new Date() },
    }),
  ]);

  await recordAudit({
    action: "auth.password_reset",
    entityType: "User",
    entityId: record.userId,
    actorId: record.userId,
  });

  redirect("/login?reset=1");
}

export async function switchInstitution(institutionId: string) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const membership = session.memberships.find(
    (item) => item.institutionId === institutionId,
  );
  if (!membership) return;

  const cookieStore = await cookies();
  cookieStore.set(
    ACTIVE_INSTITUTION_COOKIE,
    institutionId,
    INSTITUTION_COOKIE_OPTIONS,
  );
  cookieStore.delete(SUPPORT_INSTITUTION_COOKIE);

  await recordAudit({
    action: "tenant.switched",
    entityType: "Institution",
    entityId: institutionId,
    institutionId,
    actorId: session.user.id,
  });

  revalidatePath("/", "layout");
}

export async function startSupportSession(formData: FormData) {
  const session = await auth();
  if (!session?.user?.isPlatformAdmin) redirect("/login");

  const institutionId = field(formData, "institutionId");
  const reason = field(formData, "reason").trim();
  if (!institutionId || reason.length < 5) {
    redirect(`/master/institutions?error=reason`);
  }

  const institution = await db.institution.findFirst({
    where: { id: institutionId, deletedAt: null },
    select: { id: true, name: true },
  });
  if (!institution) redirect("/master/institutions?error=not-found");

  const cookieStore = await cookies();
  cookieStore.set(
    SUPPORT_INSTITUTION_COOKIE,
    institution.id,
    { ...INSTITUTION_COOKIE_OPTIONS, maxAge: 60 * 60 * 8 },
  );

  await recordAudit({
    action: "support.session_started",
    entityType: "Institution",
    entityId: institution.id,
    institutionId: institution.id,
    actorId: session.user.id,
    metadata: { reason },
  });

  redirect("/home");
}

export async function endSupportSession() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");

  const cookieStore = await cookies();
  const supportId = cookieStore.get(SUPPORT_INSTITUTION_COOKIE)?.value;
  cookieStore.delete(SUPPORT_INSTITUTION_COOKIE);

  if (supportId) {
    await recordAudit({
      action: "support.session_ended",
      entityType: "Institution",
      entityId: supportId,
      institutionId: supportId,
      actorId: session.user.id,
    });
  }

  redirect("/master");
}

export async function acceptInvitation(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const parsed = inviteAcceptSchema.safeParse({
    token: field(formData, "token"),
    name: field(formData, "name"),
    password: field(formData, "password"),
    confirmPassword: field(formData, "confirmPassword"),
  });

  if (!parsed.success) {
    return {
      error: t.text(
        parsed.error.issues[0]?.message ?? "Check the form and try again.",
      ),
    };
  }

  const invite = await db.invitation.findUnique({
    where: { token: hashOpaqueToken(parsed.data.token) },
    include: {
      institution: { select: { id: true, name: true, status: true } },
      role: { select: { id: true, key: true } },
    },
  });

  if (
    !invite ||
    invite.acceptedAt ||
    invite.expiresAt < new Date() ||
    invite.institution.status !== "ACTIVE"
  ) {
    return { error: t("This invitation is invalid or has expired.") };
  }

  const session = await auth();
  const signedInEmail = session?.user?.email?.toLowerCase() ?? null;
  if (signedInEmail && signedInEmail !== invite.email) {
    return {
      error: t(
        "You are signed in as {current}. Sign out and open the invitation as {invited}.",
        { current: signedInEmail, invited: invite.email },
      ),
    };
  }

  const activeMember = await db.membership.findFirst({
    where: {
      institutionId: invite.institutionId,
      status: "ACTIVE",
      user: { email: invite.email },
    },
    select: { id: true },
  });
  if (!activeMember) {
    const capacity = await staffCapacity(invite.institutionId, 0, true);
    if (!capacity.ok) return { error: t.text(capacity.error) };
  }

  let userId = session?.user?.id ?? null;
  let created = false;

  if (!userId) {
    const existing = await db.user.findUnique({
      where: { email: invite.email },
      select: { id: true },
    });

    if (existing) {
      return {
        error: t(
          "An account already exists for this email. Sign in first, then open the invitation link again.",
        ),
      };
    }

    if (!parsed.data.password) {
      return { error: t("Create a password to finish setting up your account.") };
    }

    const passwordCheck = passwordSchema.safeParse(parsed.data.password);
    if (!passwordCheck.success) {
      return {
        error: t.text(passwordCheck.error.issues[0]?.message ?? "Weak password."),
      };
    }

    const passwordHash = await hashPassword(parsed.data.password);
    const user = await db.user.create({
      data: {
        name: parsed.data.name,
        email: invite.email,
        passwordHash,
        status: "ACTIVE",
        emailVerifiedAt: new Date(),
      },
      select: { id: true },
    });
    userId = user.id;
    created = true;
  }

  const [membership] = await db.$transaction([
    db.membership.upsert({
      where: {
        userId_institutionId: {
          userId,
          institutionId: invite.institutionId,
        },
      },
      create: {
        userId,
        institutionId: invite.institutionId,
        roleId: invite.roleId,
        status: "ACTIVE",
      },
      update: {
        roleId: invite.roleId,
        status: "ACTIVE",
      },
      select: { id: true },
    }),
    db.invitation.update({
      where: { id: invite.id },
      data: { acceptedAt: new Date() },
    }),
  ]);

  // If a non-login staff record already exists with the invited email, link it automatically.
  const matchingStaff = await db.staffMember.findFirst({
    where: {
      institutionId: invite.institutionId,
      email: invite.email.toLowerCase(),
      membershipId: null,
      deletedAt: null,
    },
    select: { id: true },
  });
  if (matchingStaff) {
    await db.staffMember.update({
      where: { id: matchingStaff.id },
      data: { membershipId: membership.id },
    });
  }

  await recordAudit({
    action: "staff.invitation_accepted",
    entityType: "Invitation",
    entityId: invite.id,
    institutionId: invite.institutionId,
    actorId: userId,
    metadata: { email: invite.email, roleKey: invite.role?.key ?? null },
  });

  if (created && parsed.data.password) {
    const result = await authSignIn("credentials", {
      email: invite.email,
      password: parsed.data.password,
      totp: "",
      redirect: false,
    });
    const resultUrl = new URL(result, env().APP_URL);
    if (!resultUrl.searchParams.get("error")) {
      await writeLocaleCookie(await getDefaultLocale());
      redirect("/home");
    }
  }

  if (userId && session?.user?.id) {
    redirect("/home");
  }

  return {
    success: t("Invitation accepted. Sign in to continue."),
  };
}

export async function inviteStaff(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const tenant = await getTenantContext();
  const t = await getT();
  if (!tenant) return { error: t("No active institution.") };
  if (!can(tenant, PERMISSIONS.staffManage)) {
    return { error: t("You do not have permission to invite staff.") };
  }

  const parsed = inviteSchema.safeParse({
    email: field(formData, "email"),
    roleKey: field(formData, "roleKey"),
  });
  if (!parsed.success) {
    return { error: t("Enter a valid email and choose a role.") };
  }

  const role = await db.role.findFirst({
    where: { institutionId: null, key: parsed.data.roleKey },
    select: { id: true, name: true },
  });
  if (!role) return { error: t("That role is not available.") };

  const existingMember = await db.membership.findFirst({
    where: {
      institutionId: tenant.institution.id,
      user: { email: parsed.data.email },
    },
    select: { id: true },
  });
  if (existingMember) {
    return { error: t("That person is already on your team.") };
  }

  const token = createOpaqueToken();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

  const pending = await db.invitation.findFirst({
    where: {
      institutionId: tenant.institution.id,
      email: parsed.data.email,
      acceptedAt: null,
      expiresAt: { gt: new Date() },
    },
    select: { id: true },
  });

  if (!pending) {
    const capacity = await staffCapacity(tenant.institution.id, 1, true);
    if (!capacity.ok) return { error: t.text(capacity.error) };
  }

  const invitation = pending
    ? await db.invitation.update({
        where: { id: pending.id },
        data: {
          token: hashOpaqueToken(token),
          roleId: role.id,
          expiresAt,
          invitedById: tenant.user.id,
        },
      })
    : await db.invitation.create({
        data: {
          institutionId: tenant.institution.id,
          email: parsed.data.email,
          roleId: role.id,
          token: hashOpaqueToken(token),
          invitedById: tenant.user.id,
          expiresAt,
        },
      });

  const inviteUrl = `${env().APP_URL}/accept-invite?token=${token}`;
  const inviteEmail = await buildTeamInviteEmail({
    institutionName: tenant.institution.name,
    roleName: role.name,
    inviteUrl,
  });

  await sendMail({
    to: parsed.data.email,
    subject: inviteEmail.subject,
    text: inviteEmail.text,
    html: inviteEmail.html,
    institutionId: tenant.institution.id,
    template: "team_invite",
  });

  await recordAudit({
    action: "staff.invitation_sent",
    entityType: "Invitation",
    entityId: invitation.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { email: parsed.data.email, roleKey: parsed.data.roleKey },
  });

  revalidatePath("/settings/team");

  return {
    success: t("Invitation sent to {email}.", { email: parsed.data.email }),
    inviteUrl,
  };
}

export async function revokeInvitation(invitationId: string) {
  const tenant = await getTenantContext();
  if (!tenant || !can(tenant, PERMISSIONS.staffManage)) return;

  const invitation = await db.invitation.findFirst({
    where: {
      id: invitationId,
      institutionId: tenant.institution.id,
      acceptedAt: null,
    },
    select: { id: true, email: true },
  });
  if (!invitation) return;

  await db.invitation.delete({ where: { id: invitation.id } });

  await recordAudit({
    action: "staff.invitation_revoked",
    entityType: "Invitation",
    entityId: invitation.id,
    institutionId: tenant.institution.id,
    actorId: tenant.user.id,
    metadata: { email: invitation.email },
  });

  revalidatePath("/settings/team");
}

export async function startTwoFactorSetup(): Promise<
  { secret: string; otpauth: string; qr: string } | { error: string }
> {
  const session = await auth();
  const t = await getT();
  if (!session?.user?.id) return { error: t("Sign in first.") };

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { email: true, twoFactorEnabled: true },
  });
  if (!user) return { error: t("Account not found.") };
  if (user.twoFactorEnabled) {
    return { error: t("Two-factor authentication is already enabled.") };
  }

  const secret = generateSecret();
  await db.user.update({
    where: { id: session.user.id },
    data: { twoFactorSecret: secret },
  });

  const otpauth = generateURI({
    issuer: "Question Paper",
    label: user.email,
    secret,
  });
  const qr = await QRCode.toDataURL(otpauth);

  return { secret, otpauth, qr };
}

export async function verifyTwoFactorSetup(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await auth();
  const t = await getT();
  if (!session?.user?.id) return { error: t("Sign in first.") };

  const code = field(formData, "code").replace(/\s/g, "");
  if (!/^\d{6}$/.test(code)) {
    return { error: t("Enter the 6-digit code from your authenticator app.") };
  }

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { twoFactorSecret: true, twoFactorEnabled: true },
  });
  if (!user?.twoFactorSecret) {
    return { error: t("Start the setup again to get a new QR code.") };
  }
  if (user.twoFactorEnabled) {
    return { error: t("Two-factor authentication is already enabled.") };
  }

  const valid = verifySync({
    token: code,
    secret: user.twoFactorSecret,
    epochTolerance: 30,
  }).valid;
  if (!valid) return { error: t("That code is not valid. Try the next one.") };

  await db.user.update({
    where: { id: session.user.id },
    data: { twoFactorEnabled: true },
  });

  await recordAudit({
    action: "auth.two_factor_enabled",
    entityType: "User",
    entityId: session.user.id,
    actorId: session.user.id,
  });

  revalidatePath("/profile");
  return { success: t("Two-factor authentication is now enabled.") };
}

export async function disableTwoFactor(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await auth();
  const t = await getT();
  if (!session?.user?.id) return { error: t("Sign in first.") };

  const password = field(formData, "password");
  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { passwordHash: true, twoFactorEnabled: true },
  });
  if (!user?.twoFactorEnabled) {
    return { error: t("Two-factor authentication is not enabled.") };
  }
  if (!user.passwordHash || !(await verifyPassword(password, user.passwordHash))) {
    return { error: t("Your password is incorrect.") };
  }

  await db.user.update({
    where: { id: session.user.id },
    data: { twoFactorEnabled: false, twoFactorSecret: null },
  });

  await recordAudit({
    action: "auth.two_factor_disabled",
    entityType: "User",
    entityId: session.user.id,
    actorId: session.user.id,
  });

  revalidatePath("/profile");
  return { success: t("Two-factor authentication has been disabled.") };
}

import {
  INSTITUTION_TYPES,
  mergeEnabledClassLevels,
  type InstitutionTypeValue,
} from "@/lib/institution-types";

const registerSchema = z.object({
  institutionName: z.string().trim().min(2, "Enter your institution name.").max(120),
  institutionType: z.enum(INSTITUTION_TYPES),
  enabledClassLevels: z.array(z.number().int()).optional(),
  name: z.string().trim().min(2, "Enter your full name.").max(100),
  email: emailSchema,
  password: passwordSchema,
  phone: z.string().trim().min(6, "Enter a valid phone number.").max(30),
});

function slugifyName(name: string) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "institution"
  );
}

async function generateUniqueSlug(base: string) {
  let candidate = base;
  let suffix = 2;
  while (
    await db.institution.findUnique({
      where: { slug: candidate },
      select: { id: true },
    })
  ) {
    candidate = `${base}-${suffix++}`;
    if (suffix > 60) {
      candidate = `${base}-${Date.now().toString(36)}`;
      break;
    }
  }
  return candidate;
}

async function generateInstitutionCode() {
  const year = new Date().getFullYear();
  const prefix = `INS-${year}-`;
  const latest = await db.institution.findFirst({
    where: { code: { startsWith: prefix } },
    orderBy: { code: "desc" },
    select: { code: true },
  });
  const next = latest
    ? Number.parseInt(latest.code.slice(prefix.length), 10) + 1
    : 1;
  return `${prefix}${String(next).padStart(5, "0")}`;
}

export async function signInInline(input: {
  email: string;
  password: string;
  totp?: string;
}): Promise<{ ok: true } | { error: string; requires2fa?: boolean }> {
  const t = await getT();
  const parsed = loginSchema.safeParse({
    email: input.email,
    password: input.password,
    totp: input.totp?.trim() || undefined,
  });
  if (!parsed.success) {
    return { error: t("Enter a valid email and password.") };
  }
  const { email, password, totp } = parsed.data;
  try {
    const result = await authSignIn("credentials", {
      email,
      password,
      totp: totp ?? "",
      redirect: false,
    });
    const resultUrl = new URL(result, env().APP_URL);
    if (resultUrl.searchParams.get("error")) {
      const fail = signInFailure(t, resultUrl.searchParams.get("code"));
      return { error: fail.error ?? t("Email or password is incorrect."), requires2fa: fail.requires2fa };
    }
    return { ok: true };
  } catch (error) {
    if (error instanceof AuthError) {
      const fail = signInFailure(t, (error as { code?: unknown }).code);
      return { error: fail.error ?? t("Email or password is incorrect."), requires2fa: fail.requires2fa };
    }
    throw error;
  }
}

export async function changeOwnPasswordAction(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await auth();
  if (!session?.user?.id) {
    return { error: "Please sign in again." };
  }

  const currentPassword = String(formData.get("currentPassword") ?? "");
  const newPassword = String(formData.get("newPassword") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (!currentPassword) {
    return { error: "Enter your current password." };
  }
  const parsedNew = passwordSchema.safeParse(newPassword);
  if (!parsedNew.success) {
    return {
      error: parsedNew.error.issues[0]?.message ?? "Invalid new password.",
    };
  }
  if (newPassword !== confirmPassword) {
    return { error: "New password and confirmation do not match." };
  }
  if (currentPassword === newPassword) {
    return { error: "New password must be different from your current password." };
  }

  const user = await db.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, passwordHash: true },
  });
  if (!user) {
    return { error: "Account not found." };
  }
  if (user.passwordHash) {
    const valid = await verifyPassword(currentPassword, user.passwordHash);
    if (!valid) {
      return { error: "Current password is incorrect." };
    }
  }

  const nextHash = await hashPassword(newPassword);
  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: nextHash },
  });

  await recordAudit({
    action: "auth.password_changed",
    entityType: "User",
    entityId: user.id,
    actorId: user.id,
  });

  return { success: "Password updated successfully." };
}

export async function registerInstitutionAccount(input: {
  institutionName: string;
  institutionType: InstitutionTypeValue;
  enabledClassLevels?: number[];
  name: string;
  email: string;
  password: string;
  phone: string;
  callbackUrl?: string;
}): Promise<{ ok: true; redirectTo: string } | { error: string }> {
  const t = await getT();
  const parsed = registerSchema.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { error: issue ? t.text(issue.message) : t("Invalid registration details.") };
  }

  const {
    institutionName,
    institutionType,
    enabledClassLevels,
    name,
    email,
    password,
    phone,
  } = parsed.data;

  const existing = await db.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existing) {
    return { error: t("An account with this email already exists.") };
  }

  const adminRole = await db.role.findFirst({
    where: {
      institutionId: null,
      scope: "INSTITUTION",
      key: { in: ["school_admin", "institution_admin"] },
    },
    select: { id: true },
  });
  if (!adminRole) {
    return { error: t("Institution registration is temporarily unavailable.") };
  }

  const passwordHash = await hashPassword(password);
  const slug = await generateUniqueSlug(slugifyName(institutionName));
  const code = await generateInstitutionCode();
  const defaultLocale = await getDefaultLocale();

  const created = await db.$transaction(async (tx) => {
    const institution = await tx.institution.create({
      data: {
        name: institutionName,
        slug,
        code,
        type: institutionType,
        phone,
        email,
        locale: defaultLocale,
        settings: mergeEnabledClassLevels({}, enabledClassLevels ?? null) as object,
      },
      select: { id: true },
    });

    const user = await tx.user.create({
      data: {
        email,
        name,
        phone,
        passwordHash,
        locale: defaultLocale,
      },
      select: { id: true },
    });

    await tx.membership.create({
      data: {
        userId: user.id,
        institutionId: institution.id,
        roleId: adminRole.id,
        status: "ACTIVE",
      },
    });

    return { institutionId: institution.id, userId: user.id };
  });

  await authSignIn("credentials", {
    email,
    password,
    totp: "",
    redirect: false,
  });

  await writeLocaleCookie(isLocale(defaultLocale) ? defaultLocale : "bn");

  await recordAudit({
    action: "auth.institution_registered",
    entityType: "Institution",
    entityId: created.institutionId,
    institutionId: created.institutionId,
    actorId: created.userId,
    metadata: { institutionName, institutionType, email },
  });

  // Send branded welcome email to the new institution & alert Master support.
  const welcomeEmail = await buildInstitutionWelcomeEmail({
    institutionName,
    institutionCode: code,
    adminName: name,
    email,
  });
  await sendMail({
    to: email,
    subject: welcomeEmail.subject,
    text: welcomeEmail.text,
    html: welcomeEmail.html,
    institutionId: created.institutionId,
    template: "institution_welcome",
  });

  const supportEmail = await getPlatformSupportEmail();
  if (supportEmail && supportEmail.toLowerCase() !== email.toLowerCase()) {
    const alertEmail = await buildMasterNewInstitutionAlertEmail({
      institutionId: created.institutionId,
      institutionName,
      institutionCode: code,
      institutionType,
      adminName: name,
      email,
      phone,
    });
    await sendMail({
      to: supportEmail,
      subject: alertEmail.subject,
      text: alertEmail.text,
      html: alertEmail.html,
      institutionId: created.institutionId,
      template: "master_new_institution",
    });
  }

  return {
    ok: true,
    redirectTo: safePath(input.callbackUrl ?? null) ?? "/home",
  };
}
