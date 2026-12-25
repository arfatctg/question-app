"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Headset,
  Menu,
  Search,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useT } from "@/i18n/client";
import type { MessageKey } from "@/i18n/translate";
import {
  endSupportSession,
  signOutAction,
  switchInstitution,
} from "@/lib/auth-actions";
import { cn } from "@/lib/utils";
import { LanguageSwitcher } from "./language-switcher";
import type { ShellNavItem } from "./navigation";

export type ShellUser = {
  name: string;
  email: string;
  isPlatformAdmin: boolean;
};

export type ShellTenant = {
  institution: {
    id: string;
    name: string;
    brandColor: string;
    brandForeground?: string;
    logoUrl?: string | null;
  };
  memberships: { institutionId: string; institutionName: string }[];
  isSupport: boolean;
};

export type ShellNotice = {
  tone: "warning" | "danger" | "info";
  title: string;
  detail: string;
  href?: string;
  cta?: MessageKey;
};

const NOTICE_TONE: Record<ShellNotice["tone"], string> = {
  warning: "bg-warning/12 text-warning",
  danger: "bg-destructive/10 text-destructive",
  info: "bg-brand-50 text-brand-900",
};

type AppShellProps = {
  children: React.ReactNode;
  nav: ShellNavItem[];
  brandName: string;
  brandLogoUrl?: string;
  badge: string;
  searchPlaceholder: MessageKey;
  variant: "institution" | "master";
  user: ShellUser;
  tenant?: ShellTenant;
  notice?: ShellNotice | null;
};

function isActive(pathname: string, item: ShellNavItem) {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function NavLinks({
  nav,
  pathname,
  onNavigate,
}: {
  nav: ShellNavItem[];
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-3 py-2">
      {nav.map((item) => {
        const active = isActive(pathname, item);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm transition-colors",
              active
                ? "bg-surface font-semibold text-foreground"
                : "text-muted-foreground hover:bg-surface/60 hover:text-foreground",
            )}
          >
            <span className="truncate">{item.label}</span>
            <span className="flex shrink-0 items-center gap-1.5">
              {item.badgeCount && item.badgeCount > 0 ? (
                <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] leading-none font-semibold text-white tabular-nums">
                  {item.badgeCount}
                </span>
              ) : null}
              <ArrowRight
                className={cn(
                  "size-4 shrink-0 transition-opacity",
                  active ? "opacity-100" : "opacity-0",
                )}
              />
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

function InstitutionSwitcher({ tenant }: { tenant: ShellTenant }) {
  const t = useT();
  const activeId = tenant.institution.id;
  const hasChoice = tenant.memberships.length > 1;

  if (!hasChoice && !tenant.isSupport) {
    return (
      <div className="mt-3 flex items-center gap-2 rounded-xl border border-border/80 bg-surface/40 px-3 py-2 text-xs font-medium text-foreground">
        <span
          className="size-2 shrink-0 rounded-full"
          style={{ backgroundColor: tenant.institution.brandColor }}
        />
        <span className="truncate">{tenant.institution.name}</span>
      </div>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="mt-3 flex w-full items-center gap-2 rounded-xl border border-border/80 bg-surface/40 px-3 py-2 text-left text-xs font-medium text-foreground transition-colors hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
        >
          <span
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: tenant.institution.brandColor }}
          />
          <span className="truncate">{tenant.institution.name}</span>
          <ChevronDown className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-[280px]">
        <DropdownMenuLabel>{t("Switch institution")}</DropdownMenuLabel>
        {tenant.memberships.map((membership) => (
          <DropdownMenuItem
            key={membership.institutionId}
            disabled={membership.institutionId === activeId}
            onSelect={() => switchInstitution(membership.institutionId)}
          >
            <span className="truncate">{membership.institutionName}</span>
            {membership.institutionId === activeId ? (
              <Check className="ml-auto" />
            ) : null}
          </DropdownMenuItem>
        ))}
        {tenant.isSupport ? (
          <>
            <DropdownMenuSeparator />
            <form action={endSupportSession}>
              <DropdownMenuItem asChild>
                <button
                  type="submit"
                  className="w-full cursor-pointer text-left text-destructive"
                >
                  {t("End support session")}
                </button>
              </DropdownMenuItem>
            </form>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function UserCard({ user }: { user: ShellUser }) {
  return (
    <div className="flex items-center gap-2.5 px-1">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-alt text-xs font-semibold text-foreground">
        {initials(user.name) || "U"}
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs font-semibold text-foreground">
          {user.name}
        </p>
        <p className="truncate text-[11px] text-muted-foreground">
          {user.email}
        </p>
      </div>
    </div>
  );
}

function SignOutButton({ className }: { className?: string }) {
  const t = useT();
  return (
    <form action={signOutAction} className={className}>
      <Button
        type="submit"
        className="h-9 w-full rounded-full bg-ink-soft text-xs font-semibold tracking-wide text-white hover:bg-black"
      >
        {t("LOG OUT")}
      </Button>
    </form>
  );
}

export function AppShell({
  children,
  nav,
  brandName,
  brandLogoUrl,
  badge,
  searchPlaceholder,
  variant,
  user,
  tenant,
  notice,
}: AppShellProps) {
  const pathname = usePathname();
  const t = useT();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  // An institution's own logo always outranks the platform wordmark.
  const tenantLogoUrl = tenant?.institution.logoUrl;

  const brandBlock = (
    <div className="flex flex-col px-4 pt-4 pb-2">
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          {tenantLogoUrl ? (
            <Image
              src={tenantLogoUrl}
              alt=""
              width={32}
              height={32}
              unoptimized
              className="size-8 shrink-0 rounded-lg object-cover"
            />
          ) : null}
          {tenantLogoUrl || !brandLogoUrl ? (
            <p className="min-w-0 truncate text-lg leading-tight font-bold tracking-tight">
              {brandName}
            </p>
          ) : (
            <Image
              src={brandLogoUrl}
              alt={brandName}
              width={160}
              height={34}
              unoptimized
              className="h-8 w-auto max-w-[175px] object-contain"
            />
          )}
        </div>
      </div>
      {variant === "master" ? (
        <span className="mt-2 inline-flex w-fit rounded-full bg-ink-soft px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.14em] text-white uppercase">
          {badge}
        </span>
      ) : null}
      {tenant ? <InstitutionSwitcher tenant={tenant} /> : null}
    </div>
  );

  return (
    <div
      className={
        tenant
          ? "tenant-theme min-h-screen bg-[#f4f5f4] print:bg-white print:p-0"
          : "min-h-screen bg-[#f4f5f4] print:bg-white print:p-0"
      }
      style={
        tenant
          ? ({
              "--brand": tenant.institution.brandColor,
              ...(tenant.institution.brandForeground
                ? { "--brand-foreground": tenant.institution.brandForeground }
                : {}),
            } as React.CSSProperties)
          : undefined
      }
    >
      <div className="mx-auto flex min-h-screen w-full max-w-[1680px] print:block print:max-w-none">
        <aside
          aria-label={t("Primary")}
          className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col justify-between border-r border-border/80 bg-white lg:flex print:hidden"
        >
          <div className="flex min-h-0 flex-1 flex-col">
            {brandBlock}
            <NavLinks nav={nav} pathname={pathname} />
          </div>
          <div className="shrink-0 space-y-3 border-t border-border/60 p-4">
            <UserCard user={user} />
            <SignOutButton />
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col gap-5 p-3 sm:p-5 lg:p-6 print:p-0">
          {tenant?.isSupport ? (
            <div className="flex flex-col gap-3 rounded-3xl bg-ink-soft px-5 py-4 text-sm text-white sm:flex-row sm:items-center print:hidden">
              <div className="flex min-w-0 items-center gap-3">
                <Headset className="size-4 shrink-0" />
                <p className="min-w-0">
                  {t("Support mode — viewing {institution} as {email}.", {
                    institution: tenant.institution.name,
                    email: user.email,
                  })}
                </p>
              </div>
              <form action={endSupportSession} className="sm:ml-auto">
                <Button
                  type="submit"
                  variant="secondary"
                  size="sm"
                  className="bg-white/15 text-white hover:bg-white/25"
                >
                  {t("End session")}
                </Button>
              </form>
            </div>
          ) : null}

          {notice ? (
            <div
              className={cn(
                "flex flex-col gap-3 rounded-3xl px-5 py-4 text-sm sm:flex-row sm:items-center print:hidden",
                NOTICE_TONE[notice.tone],
              )}
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <p className="font-semibold">{notice.title}</p>
                <p className="min-w-0 opacity-90">{notice.detail}</p>
              </div>
              {notice.href ? (
                <Link
                  href={notice.href}
                  className="inline-flex w-fit shrink-0 items-center gap-1 font-semibold underline underline-offset-4 sm:ml-auto"
                >
                  {t(notice.cta ?? "View subscription")}
                  <ArrowRight className="size-4" />
                </Link>
              ) : null}
            </div>
          ) : null}

          <header className="flex items-center gap-5 print:hidden">
            <Dialog open={mobileOpen} onOpenChange={setMobileOpen}>
              <DialogTrigger asChild>
                <Button
                  variant="secondary"
                  size="icon"
                  aria-label={t("Open navigation")}
                  className="size-12 shrink-0 lg:hidden"
                >
                  <Menu className="size-5" />
                </Button>
              </DialogTrigger>
              <DialogContent
                showCloseButton={false}
                className="top-0 left-0 flex h-dvh w-[min(280px,calc(100vw-2rem))] max-w-none translate-x-0 translate-y-0 flex-col justify-between gap-0 rounded-none border-r border-border bg-white p-0"
              >
                <DialogTitle className="sr-only">{t("Navigation")}</DialogTitle>
                <div className="flex min-h-0 flex-1 flex-col">
                  <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {tenantLogoUrl ? (
                        <Image
                          src={tenantLogoUrl}
                          alt=""
                          width={28}
                          height={28}
                          unoptimized
                          className="size-7 shrink-0 rounded-lg object-cover"
                        />
                      ) : null}
                      {tenantLogoUrl || !brandLogoUrl ? (
                        <span className="min-w-0 truncate text-lg font-bold tracking-tight">
                          {brandName}
                        </span>
                      ) : (
                        <Image
                          src={brandLogoUrl}
                          alt={brandName}
                          width={160}
                          height={34}
                          unoptimized
                          className="h-7 w-auto max-w-[165px] object-contain"
                        />
                      )}
                    </div>
                    <DialogClose asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={t("Close navigation")}
                      >
                        <X className="size-4" />
                      </Button>
                    </DialogClose>
                  </div>
                  {tenant ? (
                    <div className="px-4 pb-2">
                      <InstitutionSwitcher tenant={tenant} />
                    </div>
                  ) : null}
                  <NavLinks
                    nav={nav}
                    pathname={pathname}
                    onNavigate={() => setMobileOpen(false)}
                  />
                </div>
                <div className="shrink-0 space-y-3 border-t border-border/60 p-4">
                  <LanguageSwitcher className="h-9 w-full bg-surface/60" />
                  <UserCard user={user} />
                  <SignOutButton />
                </div>
              </DialogContent>
            </Dialog>

            <form
              onSubmit={(event) => {
                event.preventDefault();
                toast.info(
                  t("Search will be connected to the question database."),
                );
              }}
              className="flex h-10 min-w-0 flex-1 items-center rounded-xl border border-border/80 bg-white pr-1 pl-3.5 shadow-xs"
            >
              <Input
                aria-label={t("Search")}
                placeholder={t(searchPlaceholder)}
                className="h-full flex-1 border-0 bg-transparent px-0 text-sm focus-visible:bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0"
              />
              <button
                type="submit"
                aria-label={t("Search")}
                className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-ink-soft text-white transition hover:bg-black focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
              >
                <Search className="size-4" />
              </button>
            </form>

            <LanguageSwitcher className="hidden md:flex" />

            <Button
              asChild
              className="hidden h-10 shrink-0 rounded-xl px-4 text-sm font-medium lg:inline-flex"
            >
              <a
                href="https://www.youtube.com/playlist?list=PLEjhqTt7r04k"
                target="_blank"
                rel="noopener noreferrer"
              >
                {t("Tutorial")}
                <ArrowUpRight className="size-4" />
              </a>
            </Button>
          </header>

          <main className="min-w-0 flex-1 pb-4">{children}</main>
        </div>
      </div>
    </div>
  );
}
