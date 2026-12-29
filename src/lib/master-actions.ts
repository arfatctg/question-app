"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import { auth } from "@/auth";
import { recordAudit } from "@/lib/audit";
import {
  DEFAULT_BRAND_NAME,
  getBranding,
  PLATFORM_DEFAULTS_KEY,
} from "@/lib/branding";
import { db } from "@/lib/db";
import {
  CLASS_GROUP_LABEL,
  classGroupForLevel,
  parseEntitlements,
  parsePlanPricingConfig,
  PLAN_TIER_KEYS,
  type ClassGroupKey,
  type PlanPricingConfig,
  type PlanTierKey,
  type SubscriptionEntitlements,
} from "@/lib/plan-pricing";
import { formatDate as formatSubDate } from "@/lib/subscription-status";
import {
  DEFAULT_CLASS_LEVELS_BY_TYPE,
  INSTITUTION_TYPES,
  mergeEnabledClassLevels,
  normalizeClassLevels,
} from "@/lib/institution-types";
import { getDefaultLocale } from "@/lib/platform-settings";
import { savePlanPricingConfig } from "@/lib/plan-pricing-server";
import { fulfillPurchasePayment } from "@/lib/purchase-fulfillment";
import { getT } from "@/i18n/server";
import {
  buildInstitutionWelcomeEmail,
  buildPaymentApprovedEmail,
  buildPlatformStaffWelcomeEmail,
  buildSampleEmailForAction,
  buildTeamInviteEmail,
  buildTrialActivatedEmail,
  EMAIL_ACTION_TEMPLATES,
  type EmailActionTemplateKey,
} from "@/lib/email-templates";
import {
  resetSmtpTransportCache,
  sendMail,
  verifyAndSendTestMail,
} from "@/lib/mailer";
import { hashPassword, passwordSchema, verifyPassword } from "@/lib/password";
import { PERMISSIONS, type PermissionKey } from "@/lib/permissions";
import { staffCapacity } from "@/lib/quota";
import { encryptSecret } from "@/lib/secrets";
import { canMaster } from "@/lib/session";
import { storeUpload } from "@/lib/storage";
import { validateCurriculumAlias } from "@/lib/taxonomy-alias";
import { chapterKey, parseChapterImport } from "@/lib/taxonomy-import";
import { createOpaqueToken, hashOpaqueToken } from "@/lib/tokens";
import type { ActionState } from "@/lib/form-state";

async function requireMaster(permission: PermissionKey) {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/master");
  if (!canMaster(session, permission)) redirect("/master?denied=1");
  return session;
}

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value.trim() : "";
}

function optionalText(formData: FormData, key: string) {
  const value = text(formData, key);
  return value ? value : null;
}

function int(formData: FormData, key: string, fallback = 0) {
  const value = Number.parseInt(text(formData, key), 10);
  return Number.isFinite(value) ? value : fallback;
}

function datePlus(days: number, from = new Date()) {
  const date = new Date(from);
  date.setDate(date.getDate() + days);
  return date;
}

function refresh() {
  revalidatePath("/master", "layout");
}

function firstIssue(error: z.ZodError) {
  return error.issues[0]?.message ?? "Please check the values and try again.";
}

function slugify(value: string) {
  return (
    value
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "item"
  );
}

async function uniqueInstitutionSlug(base: string) {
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

async function nextInstitutionCode() {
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

async function nextInvoiceNumber() {
  const year = new Date().getFullYear();
  const prefix = `INV-${year}-`;
  const latest = await db.invoice.findFirst({
    where: { number: { startsWith: prefix } },
    orderBy: { number: "desc" },
    select: { number: true },
  });
  const next = latest
    ? Number.parseInt(latest.number.slice(prefix.length), 10) + 1
    : 1;
  return `${prefix}${String(next).padStart(5, "0")}`;
}

const hexColor = z
  .string()
  .regex(/^#[0-9a-fA-F]{6}$/, "Brand colour must be a hex value like #276500.");

const institutionSchema = z.object({
  name: z.string().trim().min(2, "Enter the institution name.").max(120),
  nameBn: z.string().trim().max(120).optional(),
  type: z.enum(INSTITUTION_TYPES),
  brandColor: hexColor,
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Enter a valid email address.")
    .optional()
    .or(z.literal("")),
  password: z.string().optional().default(""),
  phone: z.string().trim().max(30).optional(),
  address: z.string().trim().max(300).optional(),
  principalName: z.string().trim().max(120).optional(),
  planId: z.string().trim().optional(),
  trialDays: z.coerce.number().int().min(0).max(365),
});

export async function createInstitution(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.institutionManage);

  const planIdInput = text(formData, "planId");
  const rawPassword = String(formData.get("password") ?? "");
  const parsed = institutionSchema.safeParse({
    name: text(formData, "name"),
    nameBn: text(formData, "nameBn"),
    type: text(formData, "type"),
    brandColor: text(formData, "brandColor") || "#276500",
    email: text(formData, "email"),
    password: rawPassword,
    phone: text(formData, "phone"),
    address: text(formData, "address"),
    principalName: text(formData, "principalName"),
    planId: planIdInput === "none" ? "" : planIdInput,
    trialDays: text(formData, "trialDays") || "0",
  });
  if (!parsed.success) return { error: t.text(firstIssue(parsed.error)) };

  const adminPassword = parsed.data.password;
  if (adminPassword.length > 0) {
    if (adminPassword.length < 8) {
      return { error: t("Password must be at least 8 characters.") };
    }
    if (!parsed.data.email) {
      return {
        error: t("An admin login requires a contact email address."),
      };
    }
    const existingUser = await db.user.findUnique({
      where: { email: parsed.data.email },
      select: { id: true },
    });
    if (existingUser) {
      return { error: t("An account with this email already exists.") };
    }
  }

  let enabledClassLevels: number[] | null = null;
  const rawLevels = text(formData, "enabledClassLevels");
  if (rawLevels) {
    try {
      enabledClassLevels = normalizeClassLevels(JSON.parse(rawLevels));
    } catch {
      enabledClassLevels = null;
    }
  }
  const effectiveLevels =
    enabledClassLevels ?? DEFAULT_CLASS_LEVELS_BY_TYPE[parsed.data.type];

  const isCustomTrial = parsed.data.planId === "custom-trial";
  const isTierPlan = Boolean(parsed.data.planId?.startsWith("tier:"));
  let selectedTier: PlanTierKey | null = null;
  if (isTierPlan && parsed.data.planId) {
    const maybeTier = parsed.data.planId.slice("tier:".length) as PlanTierKey;
    if (!(PLAN_TIER_KEYS as readonly string[]).includes(maybeTier)) {
      return { error: t("Choose a valid subscription plan.") };
    }
    selectedTier = maybeTier;
  }

  const legacyPlan =
    parsed.data.planId && !isTierPlan && !isCustomTrial
      ? await db.plan.findUnique({ where: { id: parsed.data.planId } })
      : null;
  if (parsed.data.planId && !isTierPlan && !isCustomTrial && !legacyPlan) {
    return { error: t("Choose a valid subscription plan.") };
  }

  const adminRole =
    adminPassword.length > 0
      ? await db.role.findFirst({
          where: {
            institutionId: null,
            scope: "INSTITUTION",
            key: { in: ["school_admin", "institution_admin"] },
          },
          select: { id: true },
        })
      : null;
  if (adminPassword.length > 0 && !adminRole) {
    return { error: t("Institution registration is temporarily unavailable.") };
  }

  const defaultLocale = await getDefaultLocale();
  const slug = await uniqueInstitutionSlug(slugify(parsed.data.name));

  let institution: { id: string; code: string; name: string } | null = null;
  let lastError: unknown = null;
  for (let attempt = 0; attempt < 4 && !institution; attempt += 1) {
    try {
      institution = await db.institution.create({
        data: {
          name: parsed.data.name,
          nameBn: parsed.data.nameBn || null,
          slug: slug === slugify(parsed.data.name) ? slug : `${slug}-${attempt}`,
          code: await nextInstitutionCode(),
          type: parsed.data.type,
          brandColor: parsed.data.brandColor,
          email: parsed.data.email || null,
          phone: parsed.data.phone || null,
          address: parsed.data.address || null,
          principalName: parsed.data.principalName || null,
          locale: defaultLocale,
          settings: mergeEnabledClassLevels({}, effectiveLevels) as Prisma.InputJsonObject,
        },
        select: { id: true, code: true, name: true },
      });
    } catch (error) {
      lastError = error;
      if (
        !(
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === "P2002"
        )
      ) {
        throw error;
      }
    }
  }

  if (!institution) {
    throw lastError instanceof Error
      ? lastError
      : new Error("Could not create the institution.");
  }

  if (adminPassword.length > 0 && parsed.data.email && adminRole) {
    const passwordHash = await hashPassword(adminPassword);
    const user = await db.user.create({
      data: {
        email: parsed.data.email,
        name: parsed.data.principalName || parsed.data.name,
        phone: parsed.data.phone || null,
        passwordHash,
        locale: defaultLocale,
      },
      select: { id: true },
    });
    await db.membership.create({
      data: {
        userId: user.id,
        institutionId: institution.id,
        roleId: adminRole.id,
        status: "ACTIVE",
      },
    });
  }

  if (isCustomTrial) {
    let basePlan = await db.plan.findFirst({
      where: { code: "modular-plan" },
      select: { id: true },
    });
    if (!basePlan) {
      basePlan = await db.plan.create({
        data: {
          code: "modular-plan",
          name: "Modular Subscription",
          description: "Class-group and custom modular subscription.",
          priceBdt: 0,
          durationDays: 365,
          trialDays: 0,
          isActive: false,
        },
        select: { id: true },
      });
    }

    const days = Math.max(1, Math.min(365, parsed.data.trialDays || 14));
    const periodStart = new Date();
    const periodEnd = datePlus(days, periodStart);
    const classGroups = Array.from(
      new Set(effectiveLevels.map((lvl) => classGroupForLevel(lvl))),
    );
    const parseCap = (raw: string): number | null => {
      const trimmed = raw.trim();
      if (!trimmed) return null;
      const n = Number.parseInt(trimmed, 10);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    };
    const isChecked = (key: string) => {
      const vals = formData.getAll(key);
      return vals.includes("true") || vals.includes("on");
    };
    const aiScanEnabled = isChecked("aiScanEnabled");
    const entitlements: SubscriptionEntitlements = {
      mode: "BUNDLE",
      tier: "STANDARD",
      classGroups,
      trialPaperLimit: parseCap(text(formData, "trialPaperLimit")),
      trialScanLimit: aiScanEnabled
        ? parseCap(text(formData, "trialScanLimit"))
        : 0,
      autoGenerateEnabled: isChecked("autoGenerateEnabled"),
      aiScanEnabled,
      answerSheetEnabled: isChecked("answerSheetEnabled"),
      resultCardEnabled: isChecked("resultCardEnabled"),
      attendanceEnabled: isChecked("attendanceEnabled"),
    };

    await db.subscription.create({
      data: {
        institutionId: institution.id,
        planId: basePlan.id,
        status: "TRIAL",
        startedAt: periodStart,
        trialEndsAt: periodEnd,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        entitlements: entitlements as unknown as Prisma.InputJsonObject,
        createdById: session.user.id,
        notes: `Custom ${days}-day trial created during onboarding.`,
      },
    });

    await db.institution.update({
      where: { id: institution.id },
      data: {
        trialEndsAt: periodEnd,
        subscriptionEndsAt: periodEnd,
      },
    });
  } else if (selectedTier) {
    let basePlan = await db.plan.findFirst({
      where: { code: "modular-plan" },
      select: { id: true },
    });
    if (!basePlan) {
      basePlan = await db.plan.create({
        data: {
          code: "modular-plan",
          name: "Modular Subscription",
          description: "Class-group and custom modular subscription.",
          priceBdt: 0,
          durationDays: 365,
          trialDays: 0,
          isActive: false,
        },
        select: { id: true },
      });
    }

    const trialDays = parsed.data.trialDays;
    const days = trialDays > 0 ? trialDays : 365;
    const periodStart = new Date();
    const periodEnd = datePlus(days, periodStart);
    const status = trialDays > 0 ? "TRIAL" : "ACTIVE";
    const classGroups = Array.from(
      new Set(effectiveLevels.map((lvl) => classGroupForLevel(lvl))),
    );
    const resultCardEnabled =
      formData.getAll("resultCardEnabled").includes("on") ||
      formData.getAll("resultCardEnabled").includes("true");
    const attendanceEnabled =
      formData.getAll("attendanceEnabled").includes("on") ||
      formData.getAll("attendanceEnabled").includes("true");
    const entitlements: SubscriptionEntitlements = {
      mode: "BUNDLE",
      tier: selectedTier,
      classGroups,
      resultCardEnabled,
      attendanceEnabled,
    };

    await db.subscription.create({
      data: {
        institutionId: institution.id,
        planId: basePlan.id,
        status,
        startedAt: periodStart,
        trialEndsAt: trialDays > 0 ? periodEnd : null,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        entitlements: entitlements as unknown as Prisma.InputJsonObject,
        createdById: session.user.id,
        notes: "Created with the institution.",
      },
    });

    await db.institution.update({
      where: { id: institution.id },
      data: {
        trialEndsAt: trialDays > 0 ? periodEnd : null,
        subscriptionEndsAt: periodEnd,
      },
    });
  } else if (legacyPlan) {
    const trialDays = parsed.data.trialDays || legacyPlan.trialDays;
    const days = trialDays > 0 ? trialDays : legacyPlan.durationDays;
    const periodStart = new Date();
    const periodEnd = datePlus(days, periodStart);
    const status = trialDays > 0 ? "TRIAL" : "ACTIVE";

    await db.subscription.create({
      data: {
        institutionId: institution.id,
        planId: legacyPlan.id,
        status,
        startedAt: periodStart,
        trialEndsAt: trialDays > 0 ? periodEnd : null,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        createdById: session.user.id,
        notes: "Created with the institution.",
      },
    });

    await db.institution.update({
      where: { id: institution.id },
      data: {
        trialEndsAt: trialDays > 0 ? periodEnd : null,
        subscriptionEndsAt: periodEnd,
      },
    });
  }

  await recordAudit({
    action: "institution.created",
    entityType: "Institution",
    entityId: institution.id,
    institutionId: institution.id,
    actorId: session.user.id,
    metadata: {
      code: institution.code,
      planCode: isCustomTrial
        ? "custom-trial"
        : selectedTier
          ? `tier:${selectedTier}`
          : (legacyPlan?.code ?? null),
      trialDays: parsed.data.trialDays,
      adminUserCreated: adminPassword.length > 0,
    },
  });

  if (parsed.data.email) {
    const planSummary = isCustomTrial
      ? `Custom Free Trial (${Math.max(1, parsed.data.trialDays || 14)}-day trial)`
      : selectedTier
        ? `${selectedTier} Bundle${parsed.data.trialDays > 0 ? ` (${parsed.data.trialDays}-day trial)` : ""}`
        : legacyPlan
        ? legacyPlan.name
        : null;
    const welcomeEmail = await buildInstitutionWelcomeEmail({
      institutionName: institution.name,
      institutionCode: institution.code,
      adminName: parsed.data.principalName || institution.name,
      email: parsed.data.email,
      temporaryPassword: adminPassword.length > 0 ? adminPassword : null,
      planSummary,
    });
    await sendMail({
      to: parsed.data.email,
      subject: welcomeEmail.subject,
      text: welcomeEmail.text,
      html: welcomeEmail.html,
      institutionId: institution.id,
      template: "institution_onboarded",
    });
  }

  refresh();
  return {
    success: t("{name} created · institution ID {code}.", {
      name: institution.name,
      code: institution.code,
    }),
  };
}

const profileSchema = institutionSchema.omit({
  planId: true,
  trialDays: true,
});

export async function updateInstitution(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.institutionManage);
  const institutionId = text(formData, "institutionId");
  if (!institutionId) return { error: t("Missing institution.") };

  const parsed = profileSchema.safeParse({
    name: text(formData, "name"),
    nameBn: text(formData, "nameBn"),
    type: text(formData, "type"),
    brandColor: text(formData, "brandColor") || "#276500",
    email: text(formData, "email"),
    phone: text(formData, "phone"),
    address: text(formData, "address"),
    principalName: text(formData, "principalName"),
  });
  if (!parsed.success) return { error: t.text(firstIssue(parsed.error)) };

  const institution = await db.institution.findUnique({
    where: { id: institutionId },
    select: { id: true, name: true },
  });
  if (!institution) return { error: t("Institution not found.") };

  await db.institution.update({
    where: { id: institutionId },
    data: {
      name: parsed.data.name,
      nameBn: parsed.data.nameBn || null,
      type: parsed.data.type,
      brandColor: parsed.data.brandColor,
      email: parsed.data.email || null,
      phone: parsed.data.phone || null,
      address: parsed.data.address || null,
      principalName: parsed.data.principalName || null,
      website: optionalText(formData, "website"),
      logoUrl: optionalText(formData, "logoUrl"),
      timezone: text(formData, "timezone") || "Asia/Dhaka",
    },
  });

  await recordAudit({
    action: "institution.updated",
    entityType: "Institution",
    entityId: institutionId,
    institutionId,
    actorId: session.user.id,
    metadata: { name: parsed.data.name },
  });

  refresh();
  return { success: t("Institution profile saved.") };
}

export async function updateInstitutionTheme(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.institutionManage);
  const institutionId = text(formData, "institutionId");
  const brandColor = text(formData, "brandColor");

  if (!institutionId) return { error: t("Missing institution.") };
  if (!hexColor.safeParse(brandColor).success) {
    return { error: t("Brand colour must be a hex value like #276500.") };
  }

  const institution = await db.institution.findUnique({
    where: { id: institutionId },
    select: { id: true, name: true },
  });
  if (!institution) return { error: t("Institution not found.") };

  await db.institution.update({
    where: { id: institutionId },
    data: {
      brandColor,
      logoUrl: optionalText(formData, "logoUrl"),
    },
  });

  await recordAudit({
    action: "institution.theme_updated",
    entityType: "Institution",
    entityId: institutionId,
    institutionId,
    actorId: session.user.id,
    metadata: { brandColor },
  });

  refresh();
  return { success: t("Theme saved for {name}.", { name: institution.name }) };
}

export async function setInstitutionStatus(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.institutionManage);
  const institutionId = text(formData, "institutionId");
  const status = text(formData, "status");
  if (!["ACTIVE", "SUSPENDED", "ARCHIVED"].includes(status)) {
    return { error: t("Unknown status.") };
  }

  const institution = await db.institution.findUnique({
    where: { id: institutionId },
    select: { id: true, name: true, status: true },
  });
  if (!institution) return { error: t("Institution not found.") };
  if (institution.status === status) return { success: t("No change.") };

  await db.institution.update({
    where: { id: institutionId },
    data: { status: status as "ACTIVE" | "SUSPENDED" | "ARCHIVED" },
  });

  await recordAudit({
    action: "institution.status_changed",
    entityType: "Institution",
    entityId: institutionId,
    institutionId,
    actorId: session.user.id,
    metadata: { from: institution.status, to: status },
  });

  refresh();
  return {
    success:
      status === "ACTIVE"
        ? t("{name} is active.", { name: institution.name })
        : t("{name} is now {status}.", {
            name: institution.name,
            status: t.text(status.toLowerCase()),
          }),
  };
}

/* ------------------------------------------------------------------ */
/* Institution people                                                  */
/* ------------------------------------------------------------------ */

export async function inviteInstitutionStaff(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.staffManage);
  const institutionId = text(formData, "institutionId");
  const email = text(formData, "email").toLowerCase();
  const roleKey = text(formData, "roleKey");

  if (!institutionId) return { error: t("Missing institution.") };
  if (!z.string().email().safeParse(email).success) {
    return { error: t("Enter a valid email address.") };
  }

  const institution = await db.institution.findUnique({
    where: { id: institutionId },
    select: { id: true, name: true },
  });
  if (!institution) return { error: t("Institution not found.") };

  const role = await db.role.findFirst({
    where: { institutionId: null, scope: "INSTITUTION", key: roleKey },
    select: { id: true, name: true },
  });
  if (!role) return { error: t("Choose a role for this person.") };

  const member = await db.membership.findFirst({
    where: { institutionId, user: { email } },
    select: { id: true },
  });
  if (member) return { error: t("That person already belongs to this institution.") };

  const token = createOpaqueToken();
  const expiresAt = datePlus(7);
  const pending = await db.invitation.findFirst({
    where: { institutionId, email, acceptedAt: null, expiresAt: { gt: new Date() } },
    select: { id: true },
  });

  if (!pending) {
    const capacity = await staffCapacity(institutionId, 1, true);
    if (!capacity.ok) return { error: t.text(capacity.error) };
  }

  const invitation = pending
    ? await db.invitation.update({
        where: { id: pending.id },
        data: {
          token: hashOpaqueToken(token),
          roleId: role.id,
          expiresAt,
          invitedById: session.user.id,
        },
      })
    : await db.invitation.create({
        data: {
          institutionId,
          email,
          roleId: role.id,
          token: hashOpaqueToken(token),
          invitedById: session.user.id,
          expiresAt,
        },
      });

  const inviteUrl = `${process.env.APP_URL ?? "http://localhost:3000"}/accept-invite?token=${token}`;
  const inviteEmail = await buildTeamInviteEmail({
    institutionName: institution.name,
    roleName: role.name,
    inviteUrl,
  });

  await sendMail({
    to: email,
    subject: inviteEmail.subject,
    text: inviteEmail.text,
    html: inviteEmail.html,
    institutionId,
    template: "team_invite",
  });

  await recordAudit({
    action: "staff.invitation_sent",
    entityType: "Invitation",
    entityId: invitation.id,
    institutionId,
    actorId: session.user.id,
    metadata: { email, roleKey },
  });

  refresh();
  return {
    success: t("Invitation ready for {email}.", { email }),
    inviteUrl,
  };
}

export async function setMembershipRole(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.staffManage);
  const membershipId = text(formData, "membershipId");
  const roleKey = text(formData, "roleKey");

  const membership = await db.membership.findUnique({
    where: { id: membershipId },
    select: { id: true, institutionId: true, userId: true, roleId: true },
  });
  if (!membership) return { error: t("Member not found.") };

  const role = await db.role.findFirst({
    where: { institutionId: null, scope: "INSTITUTION", key: roleKey },
    select: { id: true, name: true },
  });
  if (!role) return { error: t("Choose a valid role.") };

  await db.membership.update({
    where: { id: membershipId },
    data: { roleId: role.id },
  });

  await recordAudit({
    action: "staff.role_changed",
    entityType: "Membership",
    entityId: membershipId,
    institutionId: membership.institutionId,
    actorId: session.user.id,
    metadata: { roleKey },
  });

  refresh();
  return { success: t("Role changed to {name}.", { name: role.name }) };
}

export async function setMembershipStatus(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.staffManage);
  const membershipId = text(formData, "membershipId");
  const status = text(formData, "status");
  if (!["ACTIVE", "SUSPENDED"].includes(status)) {
    return { error: t("Unknown status.") };
  }

  const membership = await db.membership.findUnique({
    where: { id: membershipId },
    select: { id: true, institutionId: true },
  });
  if (!membership) return { error: t("Member not found.") };

  await db.membership.update({
    where: { id: membershipId },
    data: { status: status as "ACTIVE" | "SUSPENDED" },
  });

  await recordAudit({
    action: "staff.membership_status_changed",
    entityType: "Membership",
    entityId: membershipId,
    institutionId: membership.institutionId,
    actorId: session.user.id,
    metadata: { status },
  });

  refresh();
  return {
    success:
      status === "ACTIVE" ? t("Access restored.") : t("Access suspended."),
  };
}

export async function revokeInstitutionInvitation(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.staffManage);
  const invitationId = text(formData, "invitationId");

  const invitation = await db.invitation.findUnique({
    where: { id: invitationId },
    select: { id: true, institutionId: true, email: true, acceptedAt: true },
  });
  if (!invitation) return { error: t("Invitation not found.") };
  if (invitation.acceptedAt) {
    return { error: t("That invitation is already accepted.") };
  }

  await db.invitation.delete({ where: { id: invitationId } });

  await recordAudit({
    action: "staff.invitation_revoked",
    entityType: "Invitation",
    entityId: invitationId,
    institutionId: invitation.institutionId,
    actorId: session.user.id,
    metadata: { email: invitation.email },
  });

  refresh();
  return { success: t("Invitation revoked.") };
}

/* ------------------------------------------------------------------ */
/* Subscriptions & payments                                            */
/* ------------------------------------------------------------------ */

export async function startSubscription(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.subscriptionManage);
  const institutionId = text(formData, "institutionId");
  const planId = text(formData, "planId");
  const mode = text(formData, "mode");
  const days = int(formData, "days", 0);
  const notes = optionalText(formData, "notes");

  if (!["TRIAL", "ACTIVE", "PAST_DUE"].includes(mode)) {
    return { error: t("Choose a subscription status.") };
  }
  if (days < 1 || days > 3650) {
    return { error: t("Enter a period between 1 and 3650 days.") };
  }

  const [institution, plan] = await Promise.all([
    db.institution.findUnique({
      where: { id: institutionId },
      select: { id: true, name: true },
    }),
    db.plan.findUnique({ where: { id: planId }, select: { id: true, name: true } }),
  ]);
  if (!institution) return { error: t("Institution not found.") };
  if (!plan) return { error: t("Choose a plan.") };

  const periodStart = new Date();
  const periodEnd = datePlus(days, periodStart);

  await db.$transaction([
    db.subscription.create({
      data: {
        institutionId,
        planId,
        status: mode as "TRIAL" | "ACTIVE" | "PAST_DUE",
        startedAt: periodStart,
        trialEndsAt: mode === "TRIAL" ? periodEnd : null,
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        createdById: session.user.id,
        notes,
      },
    }),
    db.institution.update({
      where: { id: institutionId },
      data: {
        trialEndsAt: mode === "TRIAL" ? periodEnd : null,
        subscriptionEndsAt: periodEnd,
      },
    }),
  ]);

  await recordAudit({
    action: "subscription.started",
    entityType: "Subscription",
    institutionId,
    actorId: session.user.id,
    metadata: { planId, mode, days },
  });

  refresh();
  return {
    success: t("{plan} {kind} started for {institution}.", {
      plan: plan.name,
      kind: mode === "TRIAL" ? t("trial") : t("subscription"),
      institution: institution.name,
    }),
  };
}

export async function extendSubscription(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.subscriptionManage);
  const subscriptionId = text(formData, "subscriptionId");
  const days = int(formData, "days", 0);
  if (days < 1 || days > 3650) {
    return { error: t("Enter between 1 and 3650 days.") };
  }

  const subscription = await db.subscription.findUnique({
    where: { id: subscriptionId },
    select: {
      id: true,
      institutionId: true,
      status: true,
      currentPeriodEnd: true,
    },
  });
  if (!subscription) return { error: t("Subscription not found.") };

  const base =
    subscription.currentPeriodEnd > new Date()
      ? subscription.currentPeriodEnd
      : new Date();
  const newEnd = datePlus(days, base);

  await db.$transaction([
    db.subscription.update({
      where: { id: subscriptionId },
      data: {
        currentPeriodEnd: newEnd,
        status:
          subscription.status === "EXPIRED" ? "ACTIVE" : subscription.status,
      },
    }),
    db.institution.update({
      where: { id: subscription.institutionId },
      data: { subscriptionEndsAt: newEnd },
    }),
  ]);

  await recordAudit({
    action: "subscription.extended",
    entityType: "Subscription",
    entityId: subscriptionId,
    institutionId: subscription.institutionId,
    actorId: session.user.id,
    metadata: { days, newEnd: newEnd.toISOString() },
  });

  refresh();
  return { success: t("Subscription extended by {days} days.", { days }) };
}

export async function setSubscriptionStatus(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.subscriptionManage);
  const subscriptionId = text(formData, "subscriptionId");
  const status = text(formData, "status");
  if (!["TRIAL", "ACTIVE", "PAST_DUE", "EXPIRED", "CANCELLED"].includes(status)) {
    return { error: t("Unknown status.") };
  }

  const subscription = await db.subscription.findUnique({
    where: { id: subscriptionId },
    select: { id: true, institutionId: true, status: true },
  });
  if (!subscription) return { error: t("Subscription not found.") };

  await db.$transaction([
    db.subscription.update({
      where: { id: subscriptionId },
      data: {
        status: status as
          | "TRIAL"
          | "ACTIVE"
          | "PAST_DUE"
          | "EXPIRED"
          | "CANCELLED",
        cancelAtPeriodEnd: status === "CANCELLED",
      },
    }),
    db.institution.update({
      where: { id: subscription.institutionId },
      data: {
        subscriptionEndsAt:
          status === "EXPIRED" || status === "CANCELLED"
            ? new Date()
            : undefined,
      },
    }),
  ]);

  await recordAudit({
    action: "subscription.status_changed",
    entityType: "Subscription",
    entityId: subscriptionId,
    institutionId: subscription.institutionId,
    actorId: session.user.id,
    metadata: { from: subscription.status, to: status },
  });

  refresh();
  return {
    success: t("Subscription marked {status}.", {
      status: t.text(status.toLowerCase()),
    }),
  };
}

export async function recordManualPayment(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.paymentManage);
  const institutionId = text(formData, "institutionId");
  const subscriptionId = optionalText(formData, "subscriptionId");
  const amountBdt = int(formData, "amountBdt", 0);
  const extendDays = int(formData, "extendDays", 0);
  const transactionId = optionalText(formData, "transactionId");
  const notes = optionalText(formData, "notes");

  if (amountBdt < 1) {
    return { error: t("Enter the amount received in BDT.") };
  }
  if (extendDays < 0 || extendDays > 3650) {
    return { error: t("Extension days must be between 0 and 3650.") };
  }

  const [institution, subscription] = await Promise.all([
    db.institution.findUnique({
      where: { id: institutionId },
      select: { id: true, name: true },
    }),
    subscriptionId
      ? db.subscription.findUnique({
          where: { id: subscriptionId },
          select: {
            id: true,
            institutionId: true,
            currentPeriodEnd: true,
            status: true,
          },
        })
      : Promise.resolve(null),
  ]);
  if (!institution) return { error: t("Institution not found.") };
  if (subscriptionId && !subscription) {
    return { error: t("Subscription not found.") };
  }
  if (subscription && subscription.institutionId !== institutionId) {
    return { error: t("That subscription belongs to another institution.") };
  }

  const number = await nextInvoiceNumber();
  const paidAt = new Date();
  const newEnd =
    subscription && extendDays > 0
      ? datePlus(
          extendDays,
          subscription.currentPeriodEnd > paidAt
            ? subscription.currentPeriodEnd
            : paidAt,
        )
      : null;

  await db.$transaction(async (tx) => {
    const invoice = await tx.invoice.create({
      data: {
        subscriptionId: subscription?.id ?? (await latestSubscriptionId(institutionId, tx)) ?? "",
        institutionId,
        number,
        amountBdt,
        status: "PAID",
        issuedAt: paidAt,
        paidAt,
        dueAt: paidAt,
        notes,
      },
    });

    await tx.payment.create({
      data: {
        institutionId,
        subscriptionId: subscription?.id ?? null,
        invoiceId: invoice.id,
        provider: "MANUAL",
        status: "SUCCEEDED",
        amountBdt,
        transactionId,
        paidAt,
        recordedById: session.user.id,
        metadata: { notes },
      },
    });

    if (subscription && newEnd) {
      await tx.subscription.update({
        where: { id: subscription.id },
        data: {
          currentPeriodEnd: newEnd,
          status: "ACTIVE",
          cancelAtPeriodEnd: false,
        },
      });
      await tx.institution.update({
        where: { id: institutionId },
        data: { subscriptionEndsAt: newEnd },
      });
    }
  });

  await recordAudit({
    action: "payment.recorded",
    entityType: "Invoice",
    institutionId,
    actorId: session.user.id,
    metadata: { number, amountBdt, subscriptionId, extendDays },
  });

  refresh();
  return {
    success: t("Payment of ৳{amount} recorded on invoice {number}.", {
      amount: amountBdt.toLocaleString("en-BD"),
      number,
    }),
  };
}

async function latestSubscriptionId(
  institutionId: string,
  tx: Prisma.TransactionClient,
) {
  const latest = await tx.subscription.findFirst({
    where: { institutionId },
    orderBy: { currentPeriodEnd: "desc" },
    select: { id: true },
  });
  return latest?.id ?? null;
}

/* ------------------------------------------------------------------ */
/* Plans                                                               */
/* ------------------------------------------------------------------ */

const planSchema = z.object({
  name: z.string().trim().min(2, "Enter a plan name.").max(80),
  description: z.string().trim().max(300).optional(),
  priceBdt: z.coerce.number().int().min(0).max(10_000_000),
  durationDays: z.coerce.number().int().min(1).max(3650),
  trialDays: z.coerce.number().int().min(0).max(365),
  maxQuestions: z.coerce.number().int().min(0).max(10_000_000),
  maxPapers: z.coerce.number().int().min(0).max(1_000_000),
  maxStaff: z.coerce.number().int().min(0).max(10_000),
});

export async function createPlan(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.subscriptionManage);

  const parsed = planSchema.safeParse({
    name: text(formData, "name"),
    description: text(formData, "description"),
    priceBdt: text(formData, "priceBdt") || "0",
    durationDays: text(formData, "durationDays") || "365",
    trialDays: text(formData, "trialDays") || "0",
    maxQuestions: text(formData, "maxQuestions") || "0",
    maxPapers: text(formData, "maxPapers") || "0",
    maxStaff: text(formData, "maxStaff") || "0",
  });
  if (!parsed.success) return { error: t.text(firstIssue(parsed.error)) };

  let code = `plan_${slugify(parsed.data.name).replace(/-/g, "_")}`;
  if (await db.plan.findUnique({ where: { code }, select: { id: true } })) {
    code = `${code}_${randomBytes(3).toString("hex")}`;
  }

  const plan = await db.plan.create({
    data: {
      code,
      name: parsed.data.name,
      description: parsed.data.description || null,
      priceBdt: parsed.data.priceBdt,
      durationDays: parsed.data.durationDays,
      trialDays: parsed.data.trialDays,
      maxQuestions: parsed.data.maxQuestions || null,
      maxPapers: parsed.data.maxPapers || null,
      maxStaff: parsed.data.maxStaff || null,
    },
  });

  await recordAudit({
    action: "plan.created",
    entityType: "Plan",
    entityId: plan.id,
    actorId: session.user.id,
    metadata: { code, priceBdt: plan.priceBdt },
  });

  refresh();
  return { success: t("{name} plan created.", { name: plan.name }) };
}

export async function updatePlan(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.subscriptionManage);
  const planId = text(formData, "planId");

  const parsed = planSchema.safeParse({
    name: text(formData, "name"),
    description: text(formData, "description"),
    priceBdt: text(formData, "priceBdt") || "0",
    durationDays: text(formData, "durationDays") || "365",
    trialDays: text(formData, "trialDays") || "0",
    maxQuestions: text(formData, "maxQuestions") || "0",
    maxPapers: text(formData, "maxPapers") || "0",
    maxStaff: text(formData, "maxStaff") || "0",
  });
  if (!parsed.success) return { error: t.text(firstIssue(parsed.error)) };

  const existing = await db.plan.findUnique({
    where: { id: planId },
    select: { id: true },
  });
  if (!existing) return { error: t("Plan not found.") };

  await db.plan.update({
    where: { id: planId },
    data: {
      name: parsed.data.name,
      description: parsed.data.description || null,
      priceBdt: parsed.data.priceBdt,
      durationDays: parsed.data.durationDays,
      trialDays: parsed.data.trialDays,
      maxQuestions: parsed.data.maxQuestions || null,
      maxPapers: parsed.data.maxPapers || null,
      maxStaff: parsed.data.maxStaff || null,
    },
  });

  await recordAudit({
    action: "plan.updated",
    entityType: "Plan",
    entityId: planId,
    actorId: session.user.id,
    metadata: { name: parsed.data.name },
  });

  refresh();
  return { success: t("Plan updated.") };
}

export async function togglePlan(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.subscriptionManage);
  const planId = text(formData, "planId");

  const plan = await db.plan.findUnique({
    where: { id: planId },
    select: { id: true, name: true, isActive: true },
  });
  if (!plan) return { error: t("Plan not found.") };

  await db.plan.update({
    where: { id: planId },
    data: { isActive: !plan.isActive },
  });

  await recordAudit({
    action: "plan.toggled",
    entityType: "Plan",
    entityId: planId,
    actorId: session.user.id,
    metadata: { isActive: !plan.isActive },
  });

  refresh();
  return {
    success: t("{name} {action}.", {
      name: plan.name,
      action: plan.isActive ? t("retired") : t("activated"),
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Taxonomy                                                           */
/* ------------------------------------------------------------------ */

export async function createClass(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const name = text(formData, "name");
  const nameBn = text(formData, "nameBn");
  const level = int(formData, "level", 0);
  if (!name || !nameBn) {
    return { error: t("Enter both English and Bangla names.") };
  }
  if (level < 1 || level > 20) {
    return { error: t("Level must be between 1 and 20.") };
  }

  const exists = await db.class.findUnique({ where: { level }, select: { id: true } });
  if (exists) {
    return {
      error: t("Level {level} is already used by another class.", { level }),
    };
  }

  const created = await db.class.create({ data: { name, nameBn, level } });
  await recordAudit({
    action: "taxonomy.class_created",
    entityType: "Class",
    entityId: created.id,
    actorId: session.user.id,
    metadata: { name, level },
  });

  refresh();
  return { success: t("{name} added.", { name }) };
}

export async function updateClass(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const classId = text(formData, "classId");
  const name = text(formData, "name");
  const nameBn = text(formData, "nameBn");
  const level = int(formData, "level", 0);
  if (!name || !nameBn) {
    return { error: t("Enter both English and Bangla names.") };
  }

  const alias = await validateCurriculumAlias(
    classId,
    text(formData, "curriculumClassId") || null,
  );
  if (!alias.ok) return { error: t.text(alias.error) };

  const clash = await db.class.findFirst({
    where: { level, NOT: { id: classId } },
    select: { id: true },
  });
  if (clash) return { error: t("Level {level} is already used.", { level }) };

  await db.class.update({
    where: { id: classId },
    data: { name, nameBn, level, curriculumClassId: alias.ownerId },
  });
  await recordAudit({
    action: "taxonomy.class_updated",
    entityType: "Class",
    entityId: classId,
    actorId: session.user.id,
    metadata: { name, level, curriculumClassId: alias.ownerId },
  });

  refresh();
  return { success: t("Class updated.") };
}

export async function toggleClass(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const classId = text(formData, "classId");
  const current = await db.class.findUnique({
    where: { id: classId },
    select: { id: true, name: true, isActive: true },
  });
  if (!current) return { error: t("Class not found.") };

  await db.class.update({
    where: { id: classId },
    data: { isActive: !current.isActive },
  });
  await recordAudit({
    action: "taxonomy.class_toggled",
    entityType: "Class",
    entityId: classId,
    actorId: session.user.id,
    metadata: { isActive: !current.isActive },
  });

  refresh();
  return {
    success: t("{name} {state}.", {
      name: current.name,
      state: current.isActive ? t("disabled") : t("enabled"),
    }),
  };
}

export async function deleteClass(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const classId = text(formData, "classId");

  const classroom = await db.class.findUnique({
    where: { id: classId },
    select: {
      id: true,
      name: true,
      _count: {
        select: {
          questions: true,
          papers: true,
          examSlots: true,
          curriculumAliases: true,
        },
      },
    },
  });
  if (!classroom) return { error: t("Class not found.") };

  const [books, enrollments] = await Promise.all([
    db.book.count({ where: { classSubject: { classId } } }),
    db.studentEnrollment.count({ where: { classId } }),
  ]);

  const blockers: string[] = [];
  if (classroom._count.questions > 0) {
    blockers.push(
      t("{count} question(s)", { count: classroom._count.questions }),
    );
  }
  if (classroom._count.papers > 0) {
    blockers.push(t("{count} paper(s)", { count: classroom._count.papers }));
  }
  if (classroom._count.examSlots > 0) {
    blockers.push(
      t("{count} exam slot(s)", { count: classroom._count.examSlots }),
    );
  }
  if (enrollments > 0) {
    blockers.push(
      t("{count} student(s)", { count: enrollments }),
    );
  }
  if (classroom._count.curriculumAliases > 0) {
    blockers.push(
      t("{count} class(es) sharing its curriculum", {
        count: classroom._count.curriculumAliases,
      }),
    );
  }
  if (books > 0) blockers.push(t("{count} textbook(s)", { count: books }));

  if (blockers.length > 0) {
    return {
      error: t("{name} still has {blockers}. Move or delete those first.", {
        name: classroom.name,
        blockers: blockers.join(", "),
      }),
    };
  }

  await db.$transaction([
    db.classSubject.deleteMany({ where: { classId } }),
    db.class.delete({ where: { id: classId } }),
  ]);
  await recordAudit({
    action: "taxonomy.class_deleted",
    entityType: "Class",
    entityId: classId,
    actorId: session.user.id,
    metadata: { name: classroom.name },
  });

  refresh();
  return { success: t("{name} deleted.", { name: classroom.name }) };
}

export async function createSubject(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const name = text(formData, "name");
  const nameBn = text(formData, "nameBn");
  const code = text(formData, "code").toUpperCase();
  if (!name || !nameBn) {
    return { error: t("Enter both English and Bangla names.") };
  }
  if (!/^[A-Z0-9_-]{2,12}$/.test(code)) {
    return {
      error: t("Subject code must be 2–12 letters, numbers, - or _."),
    };
  }

  const exists = await db.subject.findUnique({ where: { code }, select: { id: true } });
  if (exists) return { error: t("Code {code} is already used.", { code }) };

  const maxOrder = await db.subject.aggregate({ _max: { order: true } });
  const created = await db.subject.create({
    data: { name, nameBn, code, order: (maxOrder._max.order ?? -1) + 1 },
  });
  await recordAudit({
    action: "taxonomy.subject_created",
    entityType: "Subject",
    entityId: created.id,
    actorId: session.user.id,
    metadata: { name, code },
  });

  refresh();
  return { success: t("{name} added.", { name }) };
}

export async function updateSubject(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const subjectId = text(formData, "subjectId");
  const name = text(formData, "name");
  const nameBn = text(formData, "nameBn");
  if (!name || !nameBn) {
    return { error: t("Enter both English and Bangla names.") };
  }

  await db.subject.update({ where: { id: subjectId }, data: { name, nameBn } });
  await recordAudit({
    action: "taxonomy.subject_updated",
    entityType: "Subject",
    entityId: subjectId,
    actorId: session.user.id,
    metadata: { name },
  });

  refresh();
  return { success: t("Subject updated.") };
}

export async function moveSubject(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const subjectId = text(formData, "subjectId");
  const direction = text(formData, "direction");

  const subjects = await db.subject.findMany({
    orderBy: [{ order: "asc" }, { name: "asc" }],
    select: { id: true, order: true },
  });
  const index = subjects.findIndex((item) => item.id === subjectId);
  if (index === -1) return { error: t("Subject not found.") };

  const targetIndex = direction === "up" ? index - 1 : index + 1;
  if (targetIndex < 0 || targetIndex >= subjects.length) {
    return { error: t("Already at the edge.") };
  }

  const reordered = [...subjects];
  const [moved] = reordered.splice(index, 1);
  reordered.splice(targetIndex, 0, moved);

  await db.$transaction(
    reordered.map((item, idx) =>
      db.subject.update({
        where: { id: item.id },
        data: { order: idx },
      }),
    ),
  );

  await recordAudit({
    action: "taxonomy.subject_moved",
    entityType: "Subject",
    entityId: subjectId,
    actorId: session.user.id,
    metadata: { direction },
  });

  refresh();
  return { success: t("Subject moved.") };
}

export async function reorderSubjects(
  subjectIds: string[],
): Promise<{ ok: true } | { error: string }> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  if (!Array.isArray(subjectIds) || subjectIds.length === 0) {
    return { error: t("Subject not found.") };
  }

  await db.$transaction(
    subjectIds.map((id, idx) =>
      db.subject.update({
        where: { id },
        data: { order: idx },
      }),
    ),
  );

  await recordAudit({
    action: "taxonomy.subjects_reordered",
    entityType: "Subject",
    entityId: null,
    actorId: session.user.id,
    metadata: { count: subjectIds.length },
  });

  refresh();
  return { ok: true };
}

export async function toggleSubject(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const subjectId = text(formData, "subjectId");
  const current = await db.subject.findUnique({
    where: { id: subjectId },
    select: { id: true, name: true, isActive: true },
  });
  if (!current) return { error: t("Subject not found.") };

  await db.subject.update({
    where: { id: subjectId },
    data: { isActive: !current.isActive },
  });
  await recordAudit({
    action: "taxonomy.subject_toggled",
    entityType: "Subject",
    entityId: subjectId,
    actorId: session.user.id,
    metadata: { isActive: !current.isActive },
  });

  refresh();
  return {
    success: t("{name} {state}.", {
      name: current.name,
      state: current.isActive ? t("disabled") : t("enabled"),
    }),
  };
}

export async function deleteSubject(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const subjectId = text(formData, "subjectId");

  const subject = await db.subject.findUnique({
    where: { id: subjectId },
    select: {
      id: true,
      name: true,
      code: true,
      _count: {
        select: { questions: true, papers: true, examSlots: true, examMarks: true },
      },
    },
  });
  if (!subject) return { error: t("Subject not found.") };

  const books = await db.book.count({ where: { classSubject: { subjectId } } });

  const blockers: string[] = [];
  if (subject._count.questions > 0) {
    blockers.push(t("{count} question(s)", { count: subject._count.questions }));
  }
  if (subject._count.papers > 0) {
    blockers.push(t("{count} paper(s)", { count: subject._count.papers }));
  }
  if (subject._count.examMarks > 0) {
    blockers.push(t("{count} mark(s)", { count: subject._count.examMarks }));
  }
  if (books > 0) blockers.push(t("{count} textbook(s)", { count: books }));

  if (blockers.length > 0) {
    return {
      error: t("{name} still has {blockers}. Move or delete those first.", {
        name: subject.name,
        blockers: blockers.join(", "),
      }),
    };
  }

  await db.$transaction([
    db.examSlot.deleteMany({ where: { subjectId } }),
    db.classSubject.deleteMany({ where: { subjectId } }),
    db.subject.delete({ where: { id: subjectId } }),
  ]);
  await recordAudit({
    action: "taxonomy.subject_deleted",
    entityType: "Subject",
    entityId: subjectId,
    actorId: session.user.id,
    metadata: { name: subject.name, code: subject.code },
  });

  refresh();
  return { success: t("{name} deleted.", { name: subject.name }) };
}

export async function createExamType(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const name = text(formData, "name");
  const nameBn = text(formData, "nameBn");
  if (!name) return { error: t("Enter an exam type name.") };

  let code = slugify(name).replace(/-/g, "_");
  if (await db.examType.findUnique({ where: { code }, select: { id: true } })) {
    code = `${code}_${randomBytes(2).toString("hex")}`;
  }

  const last = await db.examType.findFirst({
    orderBy: { order: "desc" },
    select: { order: true },
  });

  const created = await db.examType.create({
    data: { code, name, nameBn: nameBn || null, order: (last?.order ?? 0) + 1 },
  });
  await recordAudit({
    action: "taxonomy.exam_type_created",
    entityType: "ExamType",
    entityId: created.id,
    actorId: session.user.id,
    metadata: { name, code },
  });

  refresh();
  return { success: t("{name} added.", { name }) };
}

export async function updateExamType(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const examTypeId = text(formData, "examTypeId");
  const name = text(formData, "name");
  const nameBn = text(formData, "nameBn");
  if (!name) return { error: t("Enter an exam type name.") };

  await db.examType.update({
    where: { id: examTypeId },
    data: { name, nameBn: nameBn || null },
  });
  await recordAudit({
    action: "taxonomy.exam_type_updated",
    entityType: "ExamType",
    entityId: examTypeId,
    actorId: session.user.id,
    metadata: { name },
  });

  refresh();
  return { success: t("Exam type updated.") };
}

export async function toggleExamType(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const examTypeId = text(formData, "examTypeId");
  const current = await db.examType.findUnique({
    where: { id: examTypeId },
    select: { id: true, name: true, isActive: true },
  });
  if (!current) return { error: t("Exam type not found.") };

  await db.examType.update({
    where: { id: examTypeId },
    data: { isActive: !current.isActive },
  });
  await recordAudit({
    action: "taxonomy.exam_type_toggled",
    entityType: "ExamType",
    entityId: examTypeId,
    actorId: session.user.id,
    metadata: { isActive: !current.isActive },
  });

  refresh();
  return {
    success: t("{name} {state}.", {
      name: current.name,
      state: current.isActive ? t("disabled") : t("enabled"),
    }),
  };
}

export async function setClassSubject(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const classId = text(formData, "classId");
  const subjectId = text(formData, "subjectId");
  const active = text(formData, "active") === "true";
  if (!classId || !subjectId) {
    return { error: t("Choose a class and a subject.") };
  }

  const classroom = await db.class.findUnique({
    where: { id: classId },
    select: { curriculumClassId: true },
  });
  if (classroom?.curriculumClassId) {
    return {
      error: t(
        "This class shares another class's curriculum. Map the subject on the class it shares from.",
      ),
    };
  }

  const mapped = await db.classSubject.findUnique({
    where: { classId_subjectId: { classId, subjectId } },
    select: { id: true },
  });

  if (mapped) {
    await db.classSubject.update({
      where: { id: mapped.id },
      data: { isActive: active },
    });
  } else {
    await db.classSubject.create({ data: { classId, subjectId, isActive: active } });
  }

  await recordAudit({
    action: "taxonomy.class_subject_updated",
    entityType: "ClassSubject",
    entityId: mapped?.id ?? null,
    actorId: session.user.id,
    metadata: { classId, subjectId, active },
  });

  refresh();
  return { success: active ? "Subject mapped to the class." : "Subject unmapped." };
}

export async function updateClassSubjectCode(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const classSubjectId = text(formData, "classSubjectId");
  const rawCode = text(formData, "subjectCode");
  if (!classSubjectId) {
    return { error: t("Choose a class and a subject.") };
  }
  if (rawCode.length > 20) {
    return { error: t("Subject code must be at most 20 characters.") };
  }

  const subjectCode = rawCode || null;
  await db.classSubject.update({
    where: { id: classSubjectId },
    data: { subjectCode },
  });

  await recordAudit({
    action: "taxonomy.class_subject_code_updated",
    entityType: "ClassSubject",
    entityId: classSubjectId,
    actorId: session.user.id,
    metadata: { subjectCode },
  });

  refresh();
  return { success: t("Subject code saved.") };
}

export async function createChapter(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const classSubjectId = text(formData, "classSubjectId");
  const title = text(formData, "title");
  const titleBn = text(formData, "titleBn");
  if (!classSubjectId) {
    return { error: t("Choose a class and subject first.") };
  }
  if (!title) return { error: t("Enter a chapter title.") };

  const last = await db.chapter.findFirst({
    where: { classSubjectId },
    orderBy: { order: "desc" },
    select: { order: true },
  });

  const created = await db.chapter.create({
    data: {
      classSubjectId,
      title,
      titleBn: titleBn || null,
      order: (last?.order ?? 0) + 1,
    },
  });
  await recordAudit({
    action: "taxonomy.chapter_created",
    entityType: "Chapter",
    entityId: created.id,
    actorId: session.user.id,
    metadata: { title },
  });

  refresh();
  return { success: t("Chapter “{title}” added.", { title }) };
}

export async function bulkCreateChapters(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const classSubjectId = text(formData, "classSubjectId");
  if (!classSubjectId) {
    return { error: t("Choose a class and subject first.") };
  }

  const mapping = await db.classSubject.findUnique({
    where: { id: classSubjectId },
    select: {
      isActive: true,
      class: { select: { isActive: true } },
      subject: { select: { isActive: true } },
    },
  });
  if (!mapping?.isActive || !mapping.class.isActive || !mapping.subject.isActive) {
    return {
      error: t(
        "This class and subject are not active, so chapters cannot be added.",
      ),
    };
  }

  const parsed = parseChapterImport(text(formData, "chapters"));
  if (!parsed.ok) return { error: t.text(parsed.error) };

  const [existing, last] = await Promise.all([
    db.chapter.findMany({
      where: { classSubjectId },
      select: { title: true },
    }),
    db.chapter.findFirst({
      where: { classSubjectId },
      orderBy: { order: "desc" },
      select: { order: true },
    }),
  ]);

  const taken = new Set(existing.map((chapter) => chapterKey(chapter.title)));
  const fresh = parsed.chapters.filter((chapter) => {
    const key = chapterKey(chapter.title);
    if (taken.has(key)) return false;
    taken.add(key);
    return true;
  });
  const skipped = parsed.chapters.length - fresh.length;
  if (fresh.length === 0) {
    return {
      error: t(
        "Every chapter in this list already exists here. Nothing was added.",
      ),
    };
  }

  const start = (last?.order ?? 0) + 1;
  try {
    await db.$transaction(
      async (tx) => {
        for (let index = 0; index < fresh.length; index += 1) {
          const chapter = fresh[index];
          await tx.chapter.create({
            data: {
              classSubjectId,
              title: chapter.title,
              titleBn: chapter.titleBn,
              order: start + index,
              lessons: {
                create: chapter.lessons.map((lesson, lessonIndex) => ({
                  title: lesson.title,
                  titleBn: lesson.titleBn,
                  order: lessonIndex + 1,
                })),
              },
            },
          });
        }
      },
      { timeout: 30_000 },
    );
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return {
        error: t(
          "Someone else added chapters at the same time. Reload and try again.",
        ),
      };
    }
    throw error;
  }

  const lessons = fresh.reduce(
    (total, chapter) => total + chapter.lessons.length,
    0,
  );
  await recordAudit({
    action: "taxonomy.chapters_imported",
    entityType: "ClassSubject",
    entityId: classSubjectId,
    actorId: session.user.id,
    metadata: { chapters: fresh.length, lessons, skipped },
  });

  refresh();
  const added = `${t.plural(fresh.length, {
    one: "Added {count} chapter",
    other: "Added {count} chapters",
  })}${
    lessons > 0
      ? t.plural(lessons, {
          one: " and {count} lesson",
          other: " and {count} lessons",
        })
      : ""
  }.`;
  return {
    success:
      skipped > 0
        ? `${added} ${t.plural(skipped, {
            one: "Skipped {count} duplicate.",
            other: "Skipped {count} duplicates.",
          })}`
        : added,
  };
}

export async function updateChapter(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const chapterId = text(formData, "chapterId");
  const title = text(formData, "title");
  const titleBn = text(formData, "titleBn");
  if (!title) return { error: t("Enter a chapter title.") };

  await db.chapter.update({
    where: { id: chapterId },
    data: { title, titleBn: titleBn || null },
  });
  await recordAudit({
    action: "taxonomy.chapter_updated",
    entityType: "Chapter",
    entityId: chapterId,
    actorId: session.user.id,
    metadata: { title },
  });

  refresh();
  return { success: t("Chapter renamed.") };
}

export async function moveChapter(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const chapterId = text(formData, "chapterId");
  const direction = text(formData, "direction");

  const chapter = await db.chapter.findUnique({
    where: { id: chapterId },
    select: { id: true, classSubjectId: true, order: true },
  });
  if (!chapter) return { error: t("Chapter not found.") };

  const siblings = await db.chapter.findMany({
    where: { classSubjectId: chapter.classSubjectId },
    orderBy: { order: "asc" },
    select: { id: true, order: true },
  });
  const index = siblings.findIndex((item) => item.id === chapterId);
  const neighbour = siblings[direction === "up" ? index - 1 : index + 1];
  if (!neighbour) return { error: t("Already at the edge.") };

  await db.$transaction([
    db.chapter.update({ where: { id: chapterId }, data: { order: -1 } }),
    db.chapter.update({
      where: { id: neighbour.id },
      data: { order: chapter.order },
    }),
    db.chapter.update({
      where: { id: chapterId },
      data: { order: neighbour.order },
    }),
  ]);

  await recordAudit({
    action: "taxonomy.chapter_moved",
    entityType: "Chapter",
    entityId: chapterId,
    actorId: session.user.id,
    metadata: { direction },
  });

  refresh();
  return { success: t("Chapter reordered.") };
}

export async function deleteChapter(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const chapterId = text(formData, "chapterId");

  const chapter = await db.chapter.findUnique({
    where: { id: chapterId },
    select: {
      id: true,
      title: true,
      _count: { select: { questions: true, lessons: true } },
    },
  });
  if (!chapter) return { error: t("Chapter not found.") };
  if (chapter._count.questions > 0) {
    return {
      error: t(
        "This chapter has {count} question(s). Move or archive them first.",
        { count: chapter._count.questions },
      ),
    };
  }

  await db.chapter.delete({ where: { id: chapterId } });
  await recordAudit({
    action: "taxonomy.chapter_deleted",
    entityType: "Chapter",
    entityId: chapterId,
    actorId: session.user.id,
    metadata: { title: chapter.title, lessons: chapter._count.lessons },
  });

  refresh();
  return { success: t("Chapter “{title}” deleted.", { title: chapter.title }) };
}

export async function createLesson(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const chapterId = text(formData, "chapterId");
  const title = text(formData, "title");
  const titleBn = text(formData, "titleBn");
  if (!chapterId) return { error: t("Choose a chapter first.") };
  if (!title) return { error: t("Enter a lesson title.") };

  const last = await db.lesson.findFirst({
    where: { chapterId },
    orderBy: { order: "desc" },
    select: { order: true },
  });

  const created = await db.lesson.create({
    data: {
      chapterId,
      title,
      titleBn: titleBn || null,
      order: (last?.order ?? 0) + 1,
    },
  });
  await recordAudit({
    action: "taxonomy.lesson_created",
    entityType: "Lesson",
    entityId: created.id,
    actorId: session.user.id,
    metadata: { title },
  });

  refresh();
  return { success: t("Lesson “{title}” added.", { title }) };
}

export async function updateLesson(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const lessonId = text(formData, "lessonId");
  const title = text(formData, "title");
  const titleBn = text(formData, "titleBn");
  if (!title) return { error: t("Enter a lesson title.") };

  await db.lesson.update({
    where: { id: lessonId },
    data: { title, titleBn: titleBn || null },
  });
  await recordAudit({
    action: "taxonomy.lesson_updated",
    entityType: "Lesson",
    entityId: lessonId,
    actorId: session.user.id,
    metadata: { title },
  });

  refresh();
  return { success: t("Lesson renamed.") };
}

export async function deleteLesson(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.taxonomyManage);
  const lessonId = text(formData, "lessonId");

  const lesson = await db.lesson.findUnique({
    where: { id: lessonId },
    select: {
      id: true,
      title: true,
      _count: { select: { questions: true } },
    },
  });
  if (!lesson) return { error: t("Lesson not found.") };
  if (lesson._count.questions > 0) {
    return {
      error: t(
        "This lesson has {count} question(s). Move or archive them first.",
        { count: lesson._count.questions },
      ),
    };
  }

  await db.lesson.delete({ where: { id: lessonId } });
  await recordAudit({
    action: "taxonomy.lesson_deleted",
    entityType: "Lesson",
    entityId: lessonId,
    actorId: session.user.id,
    metadata: { title: lesson.title },
  });

  refresh();
  return { success: t("Lesson “{title}” deleted.", { title: lesson.title }) };
}

/* ------------------------------------------------------------------ */
/* Platform staff                                                      */
/* ------------------------------------------------------------------ */

function temporaryPassword() {
  return `Qp${randomBytes(6).toString("base64url")}7`;
}

export async function createPlatformStaff(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.staffManage);
  const name = text(formData, "name");
  const email = text(formData, "email").toLowerCase();
  const roleId = text(formData, "roleId");

  if (!name) return { error: t("Enter the person's name.") };
  if (!z.string().email().safeParse(email).success) {
    return { error: t("Enter a valid email address.") };
  }

  const role = await db.role.findFirst({
    where: { id: roleId, scope: "PLATFORM" },
    select: { id: true, name: true, key: true },
  });
  if (!role) return { error: t("Choose a platform role.") };

  const existing = await db.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (existing) {
    return {
      error: t(
        "An account already uses that email. Assign platform access to the existing account instead.",
      ),
    };
  }

  const password = temporaryPassword();
  const passwordHash = await hashPassword(password);

  const user = await db.user.create({
    data: {
      name,
      email,
      passwordHash,
      status: "ACTIVE",
      emailVerifiedAt: new Date(),
      platformRoleId: role.id,
    },
  });

  const staffEmail = await buildPlatformStaffWelcomeEmail({
    name,
    email,
    roleName: role.name,
    tempPassword: password,
  });
  await sendMail({
    to: email,
    subject: staffEmail.subject,
    text: staffEmail.text,
    html: staffEmail.html,
    template: "platform_staff_welcome",
  });

  await recordAudit({
    action: "staff.platform_account_created",
    entityType: "User",
    entityId: user.id,
    actorId: session.user.id,
    metadata: { email, roleKey: role.key },
  });

  refresh();
  return {
    success: t(
      "{name} can now sign in as {role}. Share this password securely — it is shown only once.",
      { name, role: role.name },
    ),
    tempPassword: password,
  };
}

export async function adminChangeUserPassword(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const session = await auth();
  if (!session?.user?.id) redirect("/login?callbackUrl=/master");

  const isSuperAdmin = Boolean(session.user.isPlatformAdmin);
  const canChangeInstPasswords =
    isSuperAdmin || canMaster(session, PERMISSIONS.institutionPasswordManage);
  if (!canChangeInstPasswords) {
    return { error: "You do not have permission to change user passwords." };
  }

  const userId = text(formData, "userId");
  const institutionId = text(formData, "institutionId") || null;
  const newPassword = String(formData.get("newPassword") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (!userId) return { error: "Target user not found." };
  const parsedPwd = passwordSchema.safeParse(newPassword);
  if (!parsedPwd.success) {
    return {
      error: parsedPwd.error.issues[0]?.message ?? "Invalid password.",
    };
  }
  if (newPassword !== confirmPassword) {
    return { error: "Password and confirmation do not match." };
  }

  const target = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      passwordHash: true,
      isPlatformAdmin: true,
      platformRoleId: true,
      memberships: { select: { institutionId: true } },
    },
  });
  if (!target) return { error: "User account not found." };

  if (!isSuperAdmin) {
    // Platform staff (non-super-admin) can only reset institution & staff passwords.
    if (target.isPlatformAdmin || target.platformRoleId !== null) {
      return {
        error: "Only a Super Admin can change platform admin passwords.",
      };
    }
    if (
      institutionId &&
      !target.memberships.some((m) => m.institutionId === institutionId)
    ) {
      return { error: "This user does not belong to the selected institution." };
    }
    if (target.memberships.length === 0) {
      return {
        error: "Only institution member passwords can be changed with this role.",
      };
    }
  }

  if (target.isPlatformAdmin) {
    const currentPassword = String(formData.get("currentPassword") ?? "");
    if (!currentPassword) {
      return {
        error: "Enter the current password to change a Super Admin password.",
      };
    }
    if (
      !target.passwordHash ||
      !(await verifyPassword(currentPassword, target.passwordHash))
    ) {
      return { error: "Current password is incorrect." };
    }
    if (currentPassword === newPassword) {
      return {
        error: "New password must be different from the current password.",
      };
    }
  }

  const passwordHash = await hashPassword(newPassword);
  await db.user.update({
    where: { id: target.id },
    data: { passwordHash },
  });

  await recordAudit({
    action: "auth.admin_password_changed",
    entityType: "User",
    entityId: target.id,
    institutionId: institutionId ?? target.memberships[0]?.institutionId ?? null,
    actorId: session.user.id,
    metadata: {
      targetEmail: target.email,
      bySuperAdmin: isSuperAdmin,
    },
  });

  refresh();
  return {
    success: `Password updated for ${target.name || target.email}.`,
  };
}

export async function setPlatformStaffRole(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.staffManage);
  const userId = text(formData, "userId");
  const roleId = text(formData, "roleId");

  const role = await db.role.findFirst({
    where: { id: roleId, scope: "PLATFORM" },
    select: { id: true, name: true, key: true },
  });
  if (!role) return { error: t("Choose a platform role.") };

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true },
  });
  if (!user) return { error: t("Staff account not found.") };

  await db.user.update({ where: { id: userId }, data: { platformRoleId: role.id } });
  await recordAudit({
    action: "staff.platform_role_changed",
    entityType: "User",
    entityId: userId,
    actorId: session.user.id,
    metadata: { roleKey: role.key },
  });

  refresh();
  return {
    success: t("{email} is now {role}. They gain access on next sign-in.", {
      email: user.email,
      role: role.name,
    }),
  };
}

export async function setPlatformStaffStatus(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.staffManage);
  const userId = text(formData, "userId");
  const status = text(formData, "status");
  if (!["ACTIVE", "SUSPENDED"].includes(status)) {
    return { error: t("Unknown status.") };
  }
  if (userId === session.user.id) {
    return { error: t("You cannot change your own account status.") };
  }

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, status: true },
  });
  if (!user) return { error: t("Staff account not found.") };

  await db.user.update({
    where: { id: userId },
    data: { status: status as "ACTIVE" | "SUSPENDED" },
  });
  await recordAudit({
    action: "staff.platform_status_changed",
    entityType: "User",
    entityId: userId,
    actorId: session.user.id,
    metadata: { from: user.status, to: status },
  });

  refresh();
  return {
    success:
      status === "ACTIVE"
        ? t("{email} reactivated.", { email: user.email })
        : t("{email} suspended.", { email: user.email }),
  };
}

export async function removePlatformAccess(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.staffManage);
  const userId = text(formData, "userId");
  if (userId === session.user.id) {
    return { error: t("You cannot remove your own platform access.") };
  }

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, email: true, isPlatformAdmin: true, platformRoleId: true },
  });
  if (!user) return { error: t("Staff account not found.") };
  if (user.isPlatformAdmin) {
    return { error: t("Super admin access cannot be removed here.") };
  }
  if (!user.platformRoleId) {
    return { error: t("This account has no platform access.") };
  }

  await db.user.update({ where: { id: userId }, data: { platformRoleId: null } });
  await recordAudit({
    action: "staff.platform_access_removed",
    entityType: "User",
    entityId: userId,
    actorId: session.user.id,
    metadata: { email: user.email },
  });

  refresh();
  return {
    success: t("Platform access removed from {email}.", { email: user.email }),
  };
}

/* ------------------------------------------------------------------ */
/* Platform roles                                                      */
/* ------------------------------------------------------------------ */

export async function createPlatformRole(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.roleManage);
  const name = text(formData, "name");
  const description = optionalText(formData, "description");
  if (name.length < 2) return { error: t("Enter a role name.") };

  let key = `platform_${slugify(name).replace(/-/g, "_")}`;
  if (
    await db.role.findFirst({
      where: { institutionId: null, key },
      select: { id: true },
    })
  ) {
    key = `${key}_${randomBytes(2).toString("hex")}`;
  }

  const role = await db.role.create({
    data: { key, name, description, scope: "PLATFORM", institutionId: null },
  });

  await recordAudit({
    action: "role.created",
    entityType: "Role",
    entityId: role.id,
    actorId: session.user.id,
    metadata: { key, name },
  });

  refresh();
  return {
    success: t("{name} created. Set its permissions next.", { name }),
  };
}

export async function updatePlatformRole(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.roleManage);
  const roleId = text(formData, "roleId");
  const name = text(formData, "name");
  const description = optionalText(formData, "description");
  if (name.length < 2) return { error: t("Enter a role name.") };

  const role = await db.role.findFirst({
    where: { id: roleId, scope: "PLATFORM" },
    select: { id: true },
  });
  if (!role) return { error: t("Platform role not found.") };

  await db.role.update({ where: { id: roleId }, data: { name, description } });
  await recordAudit({
    action: "role.updated",
    entityType: "Role",
    entityId: roleId,
    actorId: session.user.id,
    metadata: { name },
  });

  refresh();
  return { success: t("Role updated.") };
}

export async function saveRolePermissions(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.roleManage);
  const roleId = text(formData, "roleId");

  const role = await db.role.findFirst({
    where: { id: roleId, scope: "PLATFORM" },
    select: { id: true, name: true },
  });
  if (!role) return { error: t("Platform role not found.") };

  const permissions = await db.permission.findMany({
    select: { id: true, key: true },
  });

  const entries: { permissionId: string; scope: "ALL" | "OWN" | "ASSIGNED" }[] = [];
  for (const permission of permissions) {
    const value = text(formData, `perm:${permission.key}`);
    if (value === "ALL" || value === "OWN" || value === "ASSIGNED") {
      entries.push({ permissionId: permission.id, scope: value });
    }
  }

  await db.$transaction([
    db.rolePermission.deleteMany({ where: { roleId } }),
    ...(entries.length > 0
      ? [
          db.rolePermission.createMany({
            data: entries.map((entry) => ({ roleId, ...entry })),
          }),
        ]
      : []),
  ]);

  await recordAudit({
    action: "role.permissions_updated",
    entityType: "Role",
    entityId: roleId,
    actorId: session.user.id,
    metadata: { count: entries.length },
  });

  refresh();
  return {
    success: t(
      "{name}: {count} permission(s) saved. Team members get the change on next sign-in.",
      { name: role.name, count: entries.length },
    ),
  };
}

export async function deletePlatformRole(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.roleManage);
  const roleId = text(formData, "roleId");

  const role = await db.role.findFirst({
    where: { id: roleId, scope: "PLATFORM" },
    select: {
      id: true,
      name: true,
      isSystem: true,
      _count: { select: { platformMembers: true } },
    },
  });
  if (!role) return { error: t("Platform role not found.") };
  if (role.isSystem) {
    return { error: t("Built-in roles cannot be deleted.") };
  }
  if (role._count.platformMembers > 0) {
    return {
      error: t("Reassign the staff on this role before deleting it."),
    };
  }

  await db.role.delete({ where: { id: roleId } });
  await recordAudit({
    action: "role.deleted",
    entityType: "Role",
    entityId: roleId,
    actorId: session.user.id,
    metadata: { name: role.name },
  });

  refresh();
  return { success: t("{name} deleted.", { name: role.name }) };
}

/* ------------------------------------------------------------------ */
/* Platform settings                                                   */
/* ------------------------------------------------------------------ */

const DEFAULTS_KEY = PLATFORM_DEFAULTS_KEY;
const AI_KEY = "platform.ai";
const VOICE_KEY = "platform.voice";

/** The stored `platform.defaults` object, whatever shape it is in. */
function defaultsObject(value: Prisma.JsonValue | undefined): Prisma.InputJsonObject {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Prisma.InputJsonObject)
    : {};
}

/** Replaces only the given keys, so the rest of `platform.defaults` survives. */
async function writePlatformDefaults(
  patch: Prisma.InputJsonObject,
  createName = DEFAULT_BRAND_NAME,
) {
  const existing = await db.platformSetting.findUnique({
    where: { key: DEFAULTS_KEY },
    select: { value: true },
  });
  const value: Prisma.InputJsonObject = {
    platformName: createName,
    ...defaultsObject(existing?.value),
    ...patch,
  };

  await db.platformSetting.upsert({
    where: { key: DEFAULTS_KEY },
    create: { key: DEFAULTS_KEY, value },
    update: { value },
  });
}

export async function savePlatformSettings(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.settingsManage);

  const supportEmail = text(formData, "supportEmail");
  const defaultBrandColor = text(formData, "defaultBrandColor") || "#276500";
  const timezone = text(formData, "timezone") || "Asia/Dhaka";
  const locale = text(formData, "locale") || "bn";
  const defaultTrialDays = int(formData, "defaultTrialDays", 0);
  const defaultPlanId = optionalText(formData, "defaultPlanId");
  const booksEnabled = formData.get("booksEnabled") === "on";

  if (supportEmail && !z.string().email().safeParse(supportEmail).success) {
    return { error: t("Enter a valid support email.") };
  }
  if (!hexColor.safeParse(defaultBrandColor).success) {
    return { error: t("Brand colour must be a hex value like #276500.") };
  }
  if (defaultTrialDays < 0 || defaultTrialDays > 365) {
    return { error: t("Default trial must be between 0 and 365 days.") };
  }

  await writePlatformDefaults({
    supportEmail,
    defaultBrandColor,
    timezone,
    locale,
    defaultTrialDays,
    defaultPlanId,
    booksEnabled,
  });

  await recordAudit({
    action: "settings.platform_defaults_updated",
    entityType: "PlatformSetting",
    entityId: DEFAULTS_KEY,
    actorId: session.user.id,
    metadata: { supportEmail, defaultTrialDays, defaultPlanId, booksEnabled },
  });

  refresh();
  return { success: t("Platform defaults saved.") };
}

const MAX_BRAND_IMAGE_BYTES = 1024 * 1024;

export async function saveBrandingSettings(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.settingsManage);

  const platformName = text(formData, "platformName");
  if (platformName.length < 2) {
    return { error: t("Enter the platform name.") };
  }
  if (platformName.length > 60) {
    return { error: t("The platform name must be 60 characters or fewer.") };
  }

  const patch: Record<string, Prisma.InputJsonValue | null> = { platformName };

  // A new file wins over the remove checkbox when both are sent.
  const images = [
    { input: "logo", key: "logoUrl", remove: "removeLogo" },
    { input: "favicon", key: "faviconUrl", remove: "removeFavicon" },
  ] as const;
  for (const image of images) {
    const upload = formData.get(image.input);
    if (upload instanceof File && upload.size > 0) {
      const stored = await storeUpload(upload, "platform", {
        maxBytes: MAX_BRAND_IMAGE_BYTES,
      });
      if (!stored.ok) return { error: t.text(stored.error) };
      patch[image.key] = stored.file.url;
    } else if (formData.get(image.remove) === "on") {
      patch[image.key] = "";
    }
  }

  await writePlatformDefaults(patch);

  await recordAudit({
    action: "settings.branding_updated",
    entityType: "PlatformSetting",
    entityId: DEFAULTS_KEY,
    actorId: session.user.id,
    metadata: { platformName, ...patch },
  });

  refresh();
  return { success: t("Branding saved.") };
}

export async function saveAiSettings(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.settingsManage);
  const provider = text(formData, "provider");
  const model = text(formData, "model");
  const apiKey = text(formData, "apiKey");

  if (
    !["anthropic", "openai", "openrouter", "google", "deepseek"].includes(
      provider,
    )
  ) {
    return { error: t("Choose an AI provider.") };
  }
  if (!model) return { error: t("Enter the model name.") };

  const existing = await db.platformSetting.findUnique({
    where: { key: AI_KEY },
  });
  const previous = (existing?.value ?? {}) as {
    apiKeyEnc?: string;
    apiKeyLast4?: string;
  };

  if (!apiKey && !previous.apiKeyEnc) {
    return { error: t("Paste the provider API key.") };
  }

  const value = {
    provider,
    model,
    apiKeyEnc: apiKey ? encryptSecret(apiKey) : previous.apiKeyEnc,
    apiKeyLast4: apiKey ? apiKey.slice(-4) : previous.apiKeyLast4,
    updatedAt: new Date().toISOString(),
  };

  await db.platformSetting.upsert({
    where: { key: AI_KEY },
    create: { key: AI_KEY, value },
    update: { value },
  });

  await recordAudit({
    action: "settings.ai_updated",
    entityType: "PlatformSetting",
    entityId: AI_KEY,
    actorId: session.user.id,
    metadata: { provider, model, keyChanged: Boolean(apiKey) },
  });

  refresh();
  return { success: t("AI provider settings saved.") };
}

export async function clearAiKey(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.settingsManage);
  void formData;

  const existing = await db.platformSetting.findUnique({
    where: { key: AI_KEY },
  });
  if (!existing) return { success: t("No AI settings stored.") };

  const previous = (existing.value ?? {}) as {
    provider?: string | null;
    model?: string | null;
  };
  const value: Prisma.InputJsonObject = {
    provider: previous.provider ?? null,
    model: previous.model ?? null,
    updatedAt: new Date().toISOString(),
  };

  await db.platformSetting.update({ where: { key: AI_KEY }, data: { value } });
  await recordAudit({
    action: "settings.ai_key_cleared",
    entityType: "PlatformSetting",
    entityId: AI_KEY,
    actorId: session.user.id,
  });

  refresh();
  return { success: t("Stored API key removed.") };
}

export async function saveVoiceSettings(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.settingsManage);
  const provider = text(formData, "provider");
  const model = text(formData, "model");
  const apiKey = text(formData, "apiKey");

  if (!["openai", "google", "gemini"].includes(provider)) {
    return { error: t("Choose a voice provider.") };
  }
  if (!model) return { error: t("Enter the model name.") };

  const existing = await db.platformSetting.findUnique({
    where: { key: VOICE_KEY },
  });
  const previous = (existing?.value ?? {}) as {
    apiKeyEnc?: string;
    apiKeyLast4?: string;
  };

  if (!apiKey && !previous.apiKeyEnc) {
    return { error: t("Paste the provider API key.") };
  }

  const value = {
    provider,
    model,
    apiKeyEnc: apiKey ? encryptSecret(apiKey) : previous.apiKeyEnc,
    apiKeyLast4: apiKey ? apiKey.slice(-4) : previous.apiKeyLast4,
    updatedAt: new Date().toISOString(),
  };

  await db.platformSetting.upsert({
    where: { key: VOICE_KEY },
    create: { key: VOICE_KEY, value },
    update: { value },
  });

  await recordAudit({
    action: "settings.voice_updated",
    entityType: "PlatformSetting",
    entityId: VOICE_KEY,
    actorId: session.user.id,
    metadata: { provider, model, keyChanged: Boolean(apiKey) },
  });

  refresh();
  return { success: t("Voice transcription settings saved.") };
}

export async function clearVoiceKey(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.settingsManage);
  void formData;

  const existing = await db.platformSetting.findUnique({
    where: { key: VOICE_KEY },
  });
  if (!existing) return { success: t("No voice settings stored.") };

  const previous = (existing.value ?? {}) as {
    provider?: string | null;
    model?: string | null;
  };
  const value: Prisma.InputJsonObject = {
    provider: previous.provider ?? null,
    model: previous.model ?? null,
    updatedAt: new Date().toISOString(),
  };

  await db.platformSetting.update({
    where: { key: VOICE_KEY },
    data: { value },
  });
  await recordAudit({
    action: "settings.voice_key_cleared",
    entityType: "PlatformSetting",
    entityId: VOICE_KEY,
    actorId: session.user.id,
  });

  refresh();
  return { success: t("Stored voice key removed.") };
}

const SMTP_KEY = "platform.smtp";

export async function saveSmtpSettings(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.settingsManage);
  const preset = text(formData, "preset") || "custom";
  const host = text(formData, "host");
  const port = Number.parseInt(text(formData, "port") || "587", 10);
  const secure =
    formData.get("secure") === "true" || formData.get("secure") === "on";
  const user = text(formData, "user");
  const pass = String(formData.get("pass") ?? "").trim();
  const from = text(formData, "from");

  if (!host) return { error: t("Enter the SMTP host.") };
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    return { error: t("Enter a valid SMTP port (1–65535).") };
  }
  if (!from) return { error: t("Enter the From email address.") };

  const existing = await db.platformSetting.findUnique({
    where: { key: SMTP_KEY },
  });
  const previous = (existing?.value ?? {}) as {
    passEnc?: string;
    passLast4?: string | null;
  };

  const value = {
    preset,
    host,
    port,
    secure,
    user,
    passEnc: pass ? encryptSecret(pass) : previous.passEnc,
    passLast4: pass ? pass.slice(-4) : (previous.passLast4 ?? null),
    from,
    updatedAt: new Date().toISOString(),
  };

  await db.platformSetting.upsert({
    where: { key: SMTP_KEY },
    create: { key: SMTP_KEY, value },
    update: { value },
  });

  resetSmtpTransportCache();

  await recordAudit({
    action: "settings.smtp_updated",
    entityType: "PlatformSetting",
    entityId: SMTP_KEY,
    actorId: session.user.id,
    metadata: { preset, host, port, secure, user, from, passChanged: Boolean(pass) },
  });

  refresh();
  return { success: t("SMTP settings saved.") };
}

export async function clearSmtpSettings(
  _state: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.settingsManage);
  void formData;

  await db.platformSetting.deleteMany({ where: { key: SMTP_KEY } });
  resetSmtpTransportCache();

  await recordAudit({
    action: "settings.smtp_cleared",
    entityType: "PlatformSetting",
    entityId: SMTP_KEY,
    actorId: session.user.id,
  });

  refresh();
  return { success: t("Stored SMTP settings removed.") };
}

export async function testSmtpSettings(input: {
  to: string;
}): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const t = await getT();
  await requireMaster(PERMISSIONS.settingsManage);
  const to = input.to.trim();
  if (!z.string().email().safeParse(to).success) {
    return { ok: false, error: t("Enter a valid test recipient email.") };
  }
  const result = await verifyAndSendTestMail(to);
  if (!result.ok) {
    return { ok: false, error: result.error };
  }
  return {
    ok: true,
    message: t("Test email sent via {host} (ID: {id}).", {
      host: result.host,
      id: result.messageId,
    }),
  };
}

export async function sendTestEmailTemplatesAction(input: {
  to: string;
  templateKey: "all" | EmailActionTemplateKey;
}): Promise<
  | {
      ok: true;
      results: Array<{
        key: string;
        label: string;
        delivered: boolean;
        error?: string;
      }>;
    }
  | { ok: false; error: string }
> {
  const t = await getT();
  await requireMaster(PERMISSIONS.settingsManage);
  const to = input.to.trim();
  if (!z.string().email().safeParse(to).success) {
    return { ok: false, error: t("Enter a valid test recipient email.") };
  }

  const targets =
    input.templateKey === "all"
      ? EMAIL_ACTION_TEMPLATES
      : EMAIL_ACTION_TEMPLATES.filter((item) => item.key === input.templateKey);

  if (targets.length === 0) {
    return { ok: false, error: "Unknown email template." };
  }

  const results: Array<{
    key: string;
    label: string;
    delivered: boolean;
    error?: string;
  }> = [];

  for (const item of targets) {
    const rendered = await buildSampleEmailForAction(item.key);
    const sent = await sendMail({
      to,
      subject: `[Test] ${rendered.subject}`,
      text: rendered.text,
      html: rendered.html,
      template: `test_${item.key}`,
    });
    results.push({
      key: item.key,
      label: item.label,
      delivered: sent.delivered,
      error: sent.error,
    });
  }

  return { ok: true, results };
}

export async function updatePlanPricingConfigAction(
  config: PlanPricingConfig,
): Promise<{ ok: true; config: PlanPricingConfig } | { error: string }> {
  const session = await requireMaster(PERMISSIONS.subscriptionManage);
  const saved = await savePlanPricingConfig(parsePlanPricingConfig(config));
  await recordAudit({
    action: "plan.pricing_config_updated",
    entityType: "PlatformSetting",
    entityId: "plan_pricing_config",
    actorId: session.user.id,
    metadata: saved as unknown as Prisma.InputJsonObject,
  });
  refresh();
  return { ok: true, config: saved };
}

export async function assignModularSubscription(input: {
  institutionId: string;
  entitlements: SubscriptionEntitlements;
  priceBdt: number;
  days?: number;
  status?: "TRIAL" | "ACTIVE" | "PAST_DUE";
  notes?: string;
}): Promise<{ ok: true; subscriptionId: string } | { error: string }> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.subscriptionManage);

  const institution = await db.institution.findUnique({
    where: { id: input.institutionId },
    select: { id: true, name: true },
  });
  if (!institution) return { error: t("Institution not found.") };

  const parsedEnt = parseEntitlements(input.entitlements);
  if (!parsedEnt) return { error: t("Invalid plan entitlements.") };

  const days = Math.max(1, Math.min(3650, Math.round(input.days ?? 365)));
  const priceBdt = Math.max(0, Math.round(input.priceBdt));
  const status = input.status ?? "ACTIVE";
  const now = new Date();
  const end = new Date(now.getTime() + days * 86_400_000);

  let basePlan = await db.plan.findFirst({
    where: { code: "modular-plan" },
    select: { id: true },
  });
  if (!basePlan) {
    basePlan = await db.plan.create({
      data: {
        code: "modular-plan",
        name: "Modular Subscription",
        description: "Class-group and custom modular subscription.",
        priceBdt: 0,
        durationDays: 365,
        trialDays: 0,
        isActive: false,
      },
      select: { id: true },
    });
  }

  await db.subscription.updateMany({
    where: {
      institutionId: institution.id,
      status: { in: ["TRIAL", "ACTIVE", "PAST_DUE"] },
    },
    data: { status: "EXPIRED" },
  });

  const sub = await db.subscription.create({
    data: {
      institutionId: institution.id,
      planId: basePlan.id,
      status,
      startedAt: now,
      currentPeriodStart: now,
      currentPeriodEnd: end,
      trialEndsAt: status === "TRIAL" ? end : null,
      entitlements: parsedEnt as unknown as Prisma.InputJsonObject,
      notes: input.notes?.trim() || null,
      createdById: session.user.id,
    },
    select: { id: true },
  });

  await db.institution.update({
    where: { id: institution.id },
    data: {
      subscriptionEndsAt: end,
      trialEndsAt: status === "TRIAL" ? end : null,
    },
  });

  if (priceBdt > 0) {
    const invoiceNumber = `INV-${now.getFullYear()}-${String(Date.now()).slice(-6)}`;
    await db.invoice.create({
      data: {
        institutionId: institution.id,
        subscriptionId: sub.id,
        number: invoiceNumber,
        amountBdt: priceBdt,
        status: status === "ACTIVE" ? "PAID" : "OPEN",
        paidAt: status === "ACTIVE" ? now : null,
      },
    });
  }

  await recordAudit({
    action: "subscription.modular_assigned",
    entityType: "Subscription",
    entityId: sub.id,
    institutionId: institution.id,
    actorId: session.user.id,
    metadata: {
      priceBdt,
      days,
      status,
      entitlements: parsedEnt as unknown as Prisma.InputJsonObject,
    },
  });

  refresh();
  return { ok: true, subscriptionId: sub.id };
}

export async function grantCustomTrialAction(input: {
  institutionId: string;
  days: number;
  scopeMode: "GROUPS" | "CUSTOM";
  classGroups?: ClassGroupKey[];
  allowedClassIds?: string[];
  allowedSubjects?: { classId: string; subjectId: string }[];
  trialPaperLimit: number | null;
  trialScanLimit: number | null;
  resultCardEnabled: boolean;
  attendanceEnabled?: boolean;
  answerSheetEnabled: boolean;
  autoGenerateEnabled: boolean;
  aiScanEnabled: boolean;
  notes?: string;
  sendEmail?: boolean;
}): Promise<{ ok: true; subscriptionId: string } | { error: string }> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.subscriptionManage);

  const institution = await db.institution.findUnique({
    where: { id: input.institutionId },
    select: { id: true, name: true, email: true },
  });
  if (!institution) return { error: t("Institution not found.") };

  const days = Math.max(1, Math.min(365, Math.round(input.days || 14)));
  const rawEnt: SubscriptionEntitlements =
    input.scopeMode === "GROUPS"
      ? {
          mode: "BUNDLE",
          tier: "STANDARD",
          classGroups: input.classGroups ?? [],
          resultCardEnabled: input.resultCardEnabled,
          attendanceEnabled: Boolean(input.attendanceEnabled),
          trialPaperLimit: input.trialPaperLimit,
          trialScanLimit: input.aiScanEnabled ? input.trialScanLimit : 0,
          answerSheetEnabled: input.answerSheetEnabled,
          autoGenerateEnabled: input.autoGenerateEnabled,
          aiScanEnabled: input.aiScanEnabled,
        }
      : {
          mode: "CUSTOM",
          allowedClassIds: input.allowedClassIds ?? [],
          allowedSubjects: input.allowedSubjects ?? [],
          resultCardEnabled: input.resultCardEnabled,
          attendanceEnabled: Boolean(input.attendanceEnabled),
          trialPaperLimit: input.trialPaperLimit,
          trialScanLimit: input.aiScanEnabled ? input.trialScanLimit : 0,
          answerSheetEnabled: input.answerSheetEnabled,
          autoGenerateEnabled: input.autoGenerateEnabled,
          aiScanEnabled: input.aiScanEnabled,
        };

  const parsedEnt = parseEntitlements(rawEnt);
  if (!parsedEnt) return { error: t("Invalid plan entitlements.") };

  if (
    parsedEnt.mode === "BUNDLE" &&
    (parsedEnt.classGroups?.length ?? 0) === 0 &&
    !parsedEnt.resultCardEnabled &&
    !parsedEnt.attendanceEnabled
  ) {
    return {
      error: t("Select at least one class group or module for this trial."),
    };
  }
  if (
    parsedEnt.mode === "CUSTOM" &&
    (parsedEnt.allowedClassIds?.length ?? 0) === 0 &&
    (parsedEnt.allowedSubjects?.length ?? 0) === 0 &&
    !parsedEnt.resultCardEnabled &&
    !parsedEnt.attendanceEnabled
  ) {
    return {
      error: t("Select at least one class, subject, or module for this trial."),
    };
  }

  const now = new Date();
  const end = new Date(now.getTime() + days * 86_400_000);

  let basePlan = await db.plan.findFirst({
    where: { code: "modular-plan" },
    select: { id: true },
  });
  if (!basePlan) {
    basePlan = await db.plan.create({
      data: {
        code: "modular-plan",
        name: "Modular Subscription",
        description: "Class-group and custom modular subscription.",
        priceBdt: 0,
        durationDays: 365,
        trialDays: 0,
        isActive: false,
      },
      select: { id: true },
    });
  }

  await db.subscription.updateMany({
    where: {
      institutionId: institution.id,
      status: { in: ["TRIAL", "ACTIVE", "PAST_DUE"] },
    },
    data: { status: "EXPIRED" },
  });

  const sub = await db.subscription.create({
    data: {
      institutionId: institution.id,
      planId: basePlan.id,
      status: "TRIAL",
      startedAt: now,
      currentPeriodStart: now,
      currentPeriodEnd: end,
      trialEndsAt: end,
      entitlements: parsedEnt as unknown as Prisma.InputJsonObject,
      notes: input.notes?.trim() || `Custom ${days}-day trial`,
      createdById: session.user.id,
    },
    select: { id: true },
  });

  await db.institution.update({
    where: { id: institution.id },
    data: {
      trialEndsAt: end,
      subscriptionEndsAt: end,
    },
  });

  await recordAudit({
    action: "subscription.custom_trial_granted",
    entityType: "Subscription",
    entityId: sub.id,
    institutionId: institution.id,
    actorId: session.user.id,
    metadata: {
      days,
      entitlements: parsedEnt as unknown as Prisma.InputJsonObject,
    },
  });

  if (input.sendEmail !== false && institution.email) {
    const accessSummary =
      parsedEnt.mode === "BUNDLE"
        ? (parsedEnt.classGroups ?? [])
            .map((g) => CLASS_GROUP_LABEL[g])
            .join(", ") || "Modules only"
        : `${parsedEnt.allowedClassIds?.length ?? 0} class(es), ${parsedEnt.allowedSubjects?.length ?? 0} subject(s)`;

    const paperCapLabel =
      parsedEnt.trialPaperLimit == null
        ? "Unlimited papers"
        : `Up to ${parsedEnt.trialPaperLimit} paper(s)`;
    const scanCapLabel = !input.aiScanEnabled
      ? "AI Scan disabled"
      : parsedEnt.trialScanLimit == null
        ? "Unlimited AI scans"
        : `Up to ${parsedEnt.trialScanLimit} AI scan(s)`;

    const modules = ["Question Builder"];
    if (input.autoGenerateEnabled) modules.push("Auto Generate Paper");
    if (input.aiScanEnabled) modules.push("AI Paper Scanner");
    if (input.answerSheetEnabled) modules.push("Answer Sheet Generator");
    if (input.resultCardEnabled) modules.push("Result Card Module");
    if (input.attendanceEnabled) modules.push("Attendance Module");

    const trialEmail = await buildTrialActivatedEmail({
      institutionName: institution.name,
      days,
      endsAtFormatted: formatSubDate(end),
      accessSummary,
      limitsSummary: `${paperCapLabel} · ${scanCapLabel}`,
      modulesSummary: modules.join(", "),
    });
    await sendMail({
      to: institution.email,
      subject: trialEmail.subject,
      text: trialEmail.text,
      html: trialEmail.html,
      institutionId: institution.id,
      template: "trial_activated",
    });
  }

  refresh();
  return { ok: true, subscriptionId: sub.id };
}

export async function increaseInstitutionLimitsAction(input: {
  institutionId: string;
  extraPapers: number;
  extraScans: number;
  billingMode: "FREE" | "PAID";
  amountBdt?: number;
  transactionId?: string;
  notes?: string;
  sendEmail?: boolean;
}): Promise<
  | { ok: true; bonusPapers: number; bonusScans: number; invoiceNumber?: string }
  | { error: string }
> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.subscriptionManage);

  const extraPapers = Math.max(0, Math.min(10000, Math.floor(input.extraPapers || 0)));
  const extraScans = Math.max(0, Math.min(10000, Math.floor(input.extraScans || 0)));
  if (extraPapers <= 0 && extraScans <= 0) {
    return { error: "Enter at least 1 extra paper or AI scan to add." };
  }

  const isPaid = input.billingMode === "PAID";
  const amountBdt = isPaid ? Math.floor(input.amountBdt || 0) : 0;
  const transactionId = (input.transactionId ?? "").trim().slice(0, 100);
  if (isPaid && amountBdt <= 0) {
    return { error: "Enter a valid paid amount (BDT)." };
  }
  if (isPaid && !transactionId) {
    return { error: "Enter a transaction ID / payment reference." };
  }

  const [institution, currentSub] = await Promise.all([
    db.institution.findUnique({
      where: { id: input.institutionId },
      select: { id: true, name: true, email: true },
    }),
    db.subscription.findFirst({
      where: {
        institutionId: input.institutionId,
        status: { not: "EXPIRED" },
      },
      orderBy: [{ createdAt: "desc" }],
      select: { id: true, entitlements: true, currentPeriodEnd: true },
    }),
  ]);

  if (!institution) return { error: t("Institution not found.") };
  if (!currentSub) {
    return {
      error:
        "No active or trial subscription found for this institution. Assign a plan or trial first.",
    };
  }

  const existingObj =
    currentSub.entitlements &&
    typeof currentSub.entitlements === "object" &&
    !Array.isArray(currentSub.entitlements)
      ? { ...(currentSub.entitlements as Record<string, unknown>) }
      : {};

  const prevPapers =
    typeof existingObj.bonusPapers === "number" && existingObj.bonusPapers > 0
      ? Math.floor(existingObj.bonusPapers)
      : 0;
  const prevScans =
    typeof existingObj.bonusScans === "number" && existingObj.bonusScans > 0
      ? Math.floor(existingObj.bonusScans)
      : 0;

  const nextBonusPapers = prevPapers + extraPapers;
  const nextBonusScans = prevScans + extraScans;

  if (nextBonusPapers > 0) existingObj.bonusPapers = nextBonusPapers;
  if (nextBonusScans > 0) existingObj.bonusScans = nextBonusScans;
  if (extraScans > 0 && existingObj.aiScanEnabled === false) {
    existingObj.aiScanEnabled = true;
  }

  const parts: string[] = [];
  if (extraPapers > 0) parts.push(`+${extraPapers} papers`);
  if (extraScans > 0) parts.push(`+${extraScans} AI scans`);
  const summaryLabel = `Limit top-up: ${parts.join(", ")}`;
  const adminNote = (input.notes ?? "").trim().slice(0, 300);
  const now = new Date();
  let invoiceNumber: string | undefined;

  await db.$transaction(async (tx) => {
    await tx.subscription.update({
      where: { id: currentSub.id },
      data: {
        entitlements: existingObj as Prisma.InputJsonObject,
      },
    });

    if (isPaid) {
      invoiceNumber = await nextInvoiceNumber();
      const invoice = await tx.invoice.create({
        data: {
          institutionId: institution.id,
          subscriptionId: currentSub.id,
          number: invoiceNumber,
          amountBdt,
          status: "PAID",
          issuedAt: now,
          paidAt: now,
          notes: adminNote ? `${summaryLabel} (${adminNote})` : summaryLabel,
        },
        select: { id: true },
      });

      await tx.payment.create({
        data: {
          institutionId: institution.id,
          subscriptionId: currentSub.id,
          invoiceId: invoice.id,
          provider: "MANUAL",
          status: "SUCCEEDED",
          amountBdt,
          transactionId,
          paidAt: now,
          recordedById: session.user.id,
          metadata: {
            purchaseKind: "LIMIT_TOPUP",
            extraPapers,
            extraScans,
            notes: adminNote || null,
          } as Prisma.InputJsonObject,
        },
      });
    }
  });

  await recordAudit({
    action: "subscription.limits_increased",
    entityType: "Subscription",
    entityId: currentSub.id,
    institutionId: institution.id,
    actorId: session.user.id,
    metadata: {
      extraPapers,
      extraScans,
      totalBonusPapers: nextBonusPapers,
      totalBonusScans: nextBonusScans,
      billingMode: input.billingMode,
      amountBdt,
      transactionId: transactionId || null,
      invoiceNumber: invoiceNumber ?? null,
      notes: adminNote || null,
    },
  });

  if (input.sendEmail !== false && institution.email) {
    const email = await buildPaymentApprovedEmail({
      institutionName: institution.name,
      purchaseSummary: isPaid
        ? summaryLabel
        : `${summaryLabel} (Complimentary)`,
      amountBdt,
      invoiceNumber: invoiceNumber ?? null,
      validUntilFormatted: formatSubDate(currentSub.currentPeriodEnd),
    });
    await sendMail({
      to: institution.email,
      subject: email.subject,
      text: email.text,
      html: email.html,
      institutionId: institution.id,
      template: "limit_topup_granted",
    });
  }

  refresh();
  return {
    ok: true,
    bonusPapers: nextBonusPapers,
    bonusScans: nextBonusScans,
    invoiceNumber,
  };
}

export async function grantPaperCredits(input: {
  institutionId: string;
  credits: number;
  notes?: string;
}): Promise<{ ok: true; paperCredits: number } | { error: string }> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.subscriptionManage);
  const credits = Math.max(1, Math.min(10000, Math.round(input.credits)));

  const inst = await db.institution.findUnique({
    where: { id: input.institutionId },
    select: { id: true },
  });
  if (!inst) return { error: t("Institution not found.") };

  const updated = await db.institution.update({
    where: { id: inst.id },
    data: { paperCredits: { increment: credits } },
    select: { paperCredits: true },
  });

  await recordAudit({
    action: "institution.paper_credits_granted",
    entityType: "Institution",
    entityId: inst.id,
    institutionId: inst.id,
    actorId: session.user.id,
    metadata: { credits, totalAfter: updated.paperCredits, notes: input.notes?.trim() || null },
  });

  refresh();
  return { ok: true, paperCredits: updated.paperCredits };
}

export async function approvePendingPurchase(
  paymentId: string,
): Promise<{ ok: true } | { error: string }> {
  const session = await requireMaster(PERMISSIONS.subscriptionManage);
  const res = await fulfillPurchasePayment(paymentId, session.user.id);
  if ("error" in res) return res;
  refresh();
  return { ok: true };
}

export async function rejectPendingPurchase(
  paymentId: string,
): Promise<{ ok: true } | { error: string }> {
  const t = await getT();
  const session = await requireMaster(PERMISSIONS.subscriptionManage);
  const payment = await db.payment.findUnique({
    where: { id: paymentId },
    select: { id: true, institutionId: true, status: true },
  });
  if (!payment) return { error: t("Payment not found.") };
  if (payment.status !== "PENDING") {
    return { error: t("Payment is no longer pending.") };
  }
  await db.payment.update({
    where: { id: payment.id },
    data: { status: "FAILED" },
  });
  await recordAudit({
    action: "purchase.rejected",
    entityType: "Payment",
    entityId: payment.id,
    institutionId: payment.institutionId,
    actorId: session.user.id,
  });
  refresh();
  return { ok: true };
}
