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
    <nav className="flex flex-1 flex-col gap-3 overflow-y-auto px-1">
      {nav.map((item) => {
        const active = isActive(pathname, item);
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group flex h-13 items-center justify-between gap-3 rounded-full px-6 text-2xl transition-colors",
              active
                ? "bg-surface-alt text-foreground"
                : "text-muted-foreground hover:bg-surface-alt/60 hover:text-foreground",
            )}
          >
            <span className="truncate">{item.label}</span>
            <ArrowRight
              className={cn(
                "size-4 shrink-0 transition-opacity",
                active ? "opacity-100" : "opacity-0",
              )}
            />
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
      <div className="mt-4 flex items-center gap-2 px-1 text-sm text-muted-foreground">
        <span
          className="size-2.5 shrink-0 rounded-full"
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
          className="mt-4 flex w-full items-center gap-2 rounded-full bg-white/70 px-3 py-2 text-left text-sm transition-colors hover:bg-white focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
        >
          <span
            className="size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: tenant.institution.brandColor }}
          />
          <span className="truncate font-medium">
            {tenant.institution.name}
          </span>
          <ChevronDown className="ml-auto size-4 shrink-0 text-muted-foreground" />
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
    <div className="mt-3 flex items-center gap-3 rounded-3xl bg-white/60 p-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-ink-soft text-xs font-semibold text-white">
        {initials(user.name) || "U"}
      </span>
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold">{user.name}</p>
        <p className="truncate text-xs text-muted-foreground">{user.email}</p>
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
        className="h-14 w-full rounded-full bg-ink-soft text-sm font-semibold tracking-wide text-white hover:bg-black"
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
    <div className="flex flex-col px-6 pt-6 pb-6">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {tenantLogoUrl ? (
            <Image
              src={tenantLogoUrl}
              alt=""
              width={40}
              height={40}
              unoptimized
              className="size-10 shrink-0 rounded-full object-cover"
            />
          ) : null}
          {tenantLogoUrl || !brandLogoUrl ? (
            <p className="min-w-0 truncate text-[2rem] leading-tight font-semibold tracking-tight">
              {brandName}
            </p>
          ) : (
            <Image
              src={brandLogoUrl}
              alt={brandName}
              width={198}
              height={42}
              unoptimized
              className="h-10 w-auto max-w-[210px] object-contain"
            />
          )}
        </div>
      </div>
      {variant === "master" ? (
        <span className="mt-3 inline-flex w-fit rounded-full bg-ink-soft px-2.5 py-0.5 text-[10px] font-semibold tracking-[0.14em] text-white uppercase">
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
          ? "tenant-theme min-h-screen p-3 sm:p-4 lg:p-6 print:p-0"
          : "min-h-screen p-3 sm:p-4 lg:p-6 print:p-0"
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
      <div className="mx-auto flex w-full max-w-[1680px] gap-4 lg:gap-8 print:block print:max-w-none">
        <div className="sticky top-6 hidden h-[calc(100vh-3rem)] w-[280px] shrink-0 flex-col gap-3 lg:flex xl:w-[320px] print:hidden">
          <aside
            aria-label={t("Primary")}
            className="flex min-h-0 flex-1 flex-col rounded-panel bg-surface p-3"
          >
            {brandBlock}
            <NavLinks nav={nav} pathname={pathname} />
            <div className="px-1">
              <UserCard user={user} />
            </div>
          </aside>
          <SignOutButton className="shrink-0" />
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-5">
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
                className="top-3 left-3 h-[calc(100dvh-1.5rem)] w-[min(320px,calc(100vw-1.5rem))] max-w-none translate-x-0 translate-y-0 gap-0 rounded-panel border-0 bg-surface p-3"
              >
                <DialogTitle className="sr-only">{t("Navigation")}</DialogTitle>
                <div className="flex items-center justify-between gap-3 px-3 pt-3 pb-2">
                  <div className="flex min-w-0 items-center gap-2">
                    {tenantLogoUrl ? (
                      <Image
                        src={tenantLogoUrl}
                        alt=""
                        width={32}
                        height={32}
                        unoptimized
                        className="size-8 shrink-0 rounded-full object-cover"
                      />
                    ) : null}
                    {tenantLogoUrl || !brandLogoUrl ? (
                      <span className="min-w-0 truncate text-2xl font-semibold tracking-tight">
                        {brandName}
                      </span>
                    ) : (
                      <Image
                        src={brandLogoUrl}
                        alt={brandName}
                        width={198}
                        height={42}
                        unoptimized
                        className="h-8 w-auto max-w-[190px] object-contain"
                      />
                    )}
                  </div>
                  <DialogClose asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={t("Close navigation")}
                    >
                      <X className="size-5" />
                    </Button>
                  </DialogClose>
                </div>
                <NavLinks
                  nav={nav}
                  pathname={pathname}
                  onNavigate={() => setMobileOpen(false)}
                />
                <div className="px-2 pb-1">
                  <LanguageSwitcher className="h-12 w-full bg-white/70" />
                </div>
                <div className="px-2">
                  <UserCard user={user} />
                </div>
                <div className="px-2 pt-3">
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
              className="flex h-[72px] min-w-0 flex-1 items-center rounded-full bg-surface pr-2 pl-7"
            >
              <Input
                aria-label={t("Search")}
                placeholder={t(searchPlaceholder)}
                className="h-full flex-1 border-0 bg-transparent px-0 focus-visible:bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0"
              />
              <button
                type="submit"
                aria-label={t("Search")}
                className="flex size-[60px] shrink-0 items-center justify-center rounded-full bg-ink-soft text-white transition hover:bg-black focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
              >
                <Search className="size-5" />
              </button>
            </form>

            <LanguageSwitcher className="hidden md:flex" />

            <Button
              type="button"
              onClick={() =>
                toast.info(
                  t("The tutorial will be added with the help centre."),
                )
              }
              className="hidden h-[72px] shrink-0 px-8 text-lg lg:inline-flex"
            >
              {t("Tutorial")}
              <ArrowUpRight />
            </Button>
          </header>

          <main className="min-w-0 flex-1 pb-4">{children}</main>
        </div>
      </div>
    </div>
  );
}
