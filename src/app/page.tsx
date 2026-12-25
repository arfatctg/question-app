import Link from "next/link";
import {
  ArrowRight,
  Award,
  Calculator,
  Check,
  CheckCircle2,
  Database,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LogIn,
  Minus,
  Printer,
  QrCode,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Ticket,
  Users,
  X,
} from "lucide-react";
import { auth } from "@/auth";
import { LanguageSwitcher } from "@/components/app-shell/language-switcher";
import { LandingFaq } from "@/components/home/landing-faq";
import { PaperPreviewShowcase } from "@/components/home/paper-preview-showcase";
import {
  FacebookIcon,
  PUBLIC_SOCIAL_LINKS,
  WhatsAppFloatingButton,
  WhatsAppIcon,
  YouTubeIcon,
} from "@/components/public/social-support";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getT } from "@/i18n/server";
import { getBranding } from "@/lib/branding";
import { db } from "@/lib/db";
import { paymentProviders } from "@/lib/payments";
import {
  calculateBundlePriceBdt,
  CLASS_GROUP_KEYS,
  CLASS_GROUP_LABEL,
  PLAN_TIER_KEYS,
  PLAN_TIER_LABEL,
} from "@/lib/plan-pricing";
import { loadPlanPricingConfig } from "@/lib/plan-pricing-server";
import {
  PlanCalculator,
  type CalculatorClassItem,
} from "./(institution)/settings/subscription/plan-calculator";

export default async function HomePage() {
  const [session, t, branding, pricingConfig, classRows] = await Promise.all([
    auth(),
    getT(),
    getBranding(),
    loadPlanPricingConfig(),
    db.class.findMany({
      where: { isActive: true },
      orderBy: { level: "asc" },
      select: {
        id: true,
        name: true,
        level: true,
        subjects: {
          where: { isActive: true, subject: { isActive: true } },
          orderBy: [{ subject: { order: "asc" } }, { subject: { name: "asc" } }],
          select: { subject: { select: { id: true, name: true } } },
        },
      },
    }),
  ]);

  const isLoggedIn = Boolean(session?.user?.id);
  const dashboardHref =
    session?.user?.isPlatformAdmin || session?.user?.platformAccess
      ? "/master"
      : "/home";

  const calculatorClasses: CalculatorClassItem[] = classRows.map((c) => ({
    id: c.id,
    name: c.name,
    level: c.level,
    subjects: c.subjects.map((cs) => cs.subject),
  }));

  const coreFeatures = [
    {
      icon: FileText,
      tone: "bg-emerald-50 border-emerald-100",
      iconTone: "bg-white text-emerald-700",
      eyebrow: t("PAPER BUILDER"),
      title: t("Visual & Card Paper Builder"),
      desc: t(
        "Build CQ, MCQ, and Mixed papers with drag-and-drop reordering, part dividers, and live visual editing.",
      ),
    },
    {
      icon: QrCode,
      tone: "bg-teal-50 border-teal-100",
      iconTone: "bg-white text-teal-700",
      eyebrow: t("PHONE CAMERA QR"),
      title: t("AI Paper & Student Scan"),
      desc: t(
        "Snap printed question papers or student lists from your phone camera and import them straight into your library.",
      ),
    },
    {
      icon: Award,
      tone: "bg-amber-50/70 border-amber-100",
      iconTone: "bg-white text-amber-700",
      eyebrow: t("RESULTS & ADMITS"),
      title: t("Admit & Result Cards"),
      desc: t(
        "Generate bilingual admit cards with photos & routines, bulk-enter CQ/MCQ marks, and print official transcripts.",
      ),
    },
    {
      icon: Users,
      tone: "bg-lime-50/80 border-lime-100",
      iconTone: "bg-white text-lime-700",
      eyebrow: t("FULL LIFECYCLE"),
      title: t("Sessions & Class Promotion"),
      desc: t(
        "Promote students year-over-year by merit rank, preserve historical records, and manage teacher permissions.",
      ),
    },
  ];

  const advantages = [
    {
      icon: Printer,
      tone: "bg-emerald-50/70 border-emerald-100",
      iconTone: "bg-emerald-100 text-emerald-800",
      eyebrow: t("PRINT IMPOSITION"),
      title: t("Booklet & Divided Print"),
      desc: t(
        "Auto-impose 4-page landscape booklets or 2-up divided sheets with cutting guides — no manual page shuffling.",
      ),
    },
    {
      icon: Database,
      tone: "bg-sky-50/70 border-sky-100",
      iconTone: "bg-sky-100 text-sky-800",
      eyebrow: t("QUESTION BANK"),
      title: t("Global + Private Library"),
      desc: t(
        "Start immediately with curated NCTB questions across Play–12, plus unlimited storage in your private library.",
      ),
    },
    {
      icon: Calculator,
      tone: "bg-lime-50/70 border-lime-100",
      iconTone: "bg-lime-100 text-lime-800",
      eyebrow: t("MATH & TABLES"),
      title: t("Fractions, Roots & Tables"),
      desc: t(
        "Write crisp fractions, powers, roots, and structured math tables natively with Bangla & English font fidelity.",
      ),
    },
    {
      icon: ShieldCheck,
      tone: "bg-amber-50/70 border-amber-100",
      iconTone: "bg-amber-100 text-amber-800",
      eyebrow: t("FLEXIBLE BILLING"),
      title: t("Pay Only For What You Need"),
      desc: t(
        "Pick a yearly bundle, choose individual classes or subjects, or buy Pay-Per-Paper credits with zero lock-in.",
      ),
    },
  ];

  const comparisonRows = [
    {
      feature: t("Bangla, English & Math fractions/tables formatting"),
      us: "yes" as const,
      manual: "partial" as const,
      generic: "no" as const,
    },
    {
      feature: t("4-page Booklet & 2-up Divided print with cutting guides"),
      us: "yes" as const,
      manual: "no" as const,
      generic: "no" as const,
    },
    {
      feature: t("AI scan from phone camera QR (papers & student forms)"),
      us: "yes" as const,
      manual: "no" as const,
      generic: "no" as const,
    },
    {
      feature: t("Curated NCTB Play–12 Global Bank + Private Library"),
      us: "yes" as const,
      manual: "no" as const,
      generic: "partial" as const,
    },
    {
      feature: t("Admit cards, CQ/MCQ separate pass, GPA scale & transcripts"),
      us: "yes" as const,
      manual: "partial" as const,
      generic: "no" as const,
    },
    {
      feature: t("Per-class, per-subject & Pay-Per-Paper flexible pricing"),
      us: "yes" as const,
      manual: "no" as const,
      generic: "partial" as const,
    },
  ];

  const steps = [
    {
      num: "01",
      title: t("Pick your plan"),
      desc: t(
        "Choose a yearly bundle, pick specific classes/subjects, or start with Pay-Per-Paper credits.",
      ),
    },
    {
      num: "02",
      title: t("Add or scan questions"),
      desc: t(
        "Select from the Global Bank, type with math & table support, or scan printed papers with AI.",
      ),
    },
    {
      num: "03",
      title: t("Preview & print"),
      desc: t(
        "Fine-tune margins, font size, columns, and Booklet/Divided/General mode, then print or export PDF.",
      ),
    },
    {
      num: "04",
      title: t("Publish results"),
      desc: t(
        "Generate bilingual admit cards, enter subject marks in bulk, export result cards, and promote classes.",
      ),
    },
  ];

  function renderCellStatus(status: "yes" | "partial" | "no") {
    if (status === "yes") {
      return (
        <span className="inline-flex size-6 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
          <Check className="size-3.5 stroke-[2.5]" />
        </span>
      );
    }
    if (status === "partial") {
      return (
        <span className="inline-flex size-6 items-center justify-center rounded-full bg-amber-100 text-amber-700">
          <Minus className="size-3.5 stroke-[2.5]" />
        </span>
      );
    }
    return (
      <span className="inline-flex size-6 items-center justify-center rounded-full bg-neutral-100 text-neutral-400">
        <X className="size-3.5 stroke-[2.5]" />
      </span>
    );
  }

  return (
    <div className="min-h-screen overflow-x-clip bg-white text-foreground">
      {/* Sticky Clean Header */}
      <header className="sticky top-0 z-40 border-b border-border/70 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2.5 sm:gap-4 sm:px-6 sm:py-3">
          <Link
            href="/"
            className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden font-semibold sm:flex-none sm:gap-2.5"
          >
            {branding.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={branding.logoUrl}
                alt={branding.name}
                className="h-7 w-auto max-w-full object-contain object-left sm:h-11 sm:max-w-[200px]"
              />
            ) : (
              <span className="truncate text-base tracking-tight sm:text-lg">
                {branding.name}
              </span>
            )}
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium text-muted-foreground md:flex">
            <a href="#features" className="transition-colors hover:text-foreground">
              {t("Features")}
            </a>
            <a href="#why-us" className="transition-colors hover:text-foreground">
              {t("Why Us")}
            </a>
            <a href="#pricing" className="transition-colors hover:text-foreground">
              {t("Plans & Pricing")}
            </a>
            <a href="#checkout" className="transition-colors hover:text-foreground">
              {t("Checkout")}
            </a>
            <a href="#faq" className="transition-colors hover:text-foreground">
              {t("FAQ")}
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <LanguageSwitcher className="h-8 rounded-lg px-2 text-xs sm:h-9 sm:px-3" />
            {isLoggedIn ? (
              <Button asChild variant="brand" size="sm" className="h-8 rounded-lg px-2.5 text-xs sm:h-9 sm:px-3 sm:text-sm">
                <Link href={dashboardHref}>
                  <LayoutDashboard className="size-3.5 sm:size-4" />
                  {t("Dashboard")}
                </Link>
              </Button>
            ) : (
              <Button asChild variant="brand" size="sm" className="h-8 rounded-lg px-2.5 text-xs sm:h-9 sm:px-3 sm:text-sm">
                <Link href="/login">
                  <LogIn className="size-3.5 sm:size-4" />
                  {t("Login / Register")}
                </Link>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Dark Forest-Emerald Hero Banner */}
      <section className="relative overflow-hidden bg-gradient-to-br from-[#122904] via-[#1f490a] to-[#2e6c16] text-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-emerald-400/10 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 -left-24 size-96 rounded-full bg-lime-300/10 blur-3xl"
        />

        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 py-14 sm:px-6 sm:py-20 lg:grid-cols-[1.05fr_0.95fr]">
          <div className="flex min-w-0 flex-col items-start gap-5 text-left">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-emerald-100 backdrop-blur-xs">
              <Sparkles className="size-3.5" />
              {t("For Schools, Colleges, Madrasahs & Coaching")}
            </span>

            <h1 className="text-3xl font-bold tracking-tight sm:text-5xl sm:leading-[1.12]">
              {t("Create Board-Ready Question Papers & Exam Results in Minutes")}
            </h1>

            <p className="max-w-xl text-sm leading-relaxed text-emerald-50/85 sm:text-base">
              {t(
                "Build CQ, MCQ & Mixed papers from NCTB curricula, scan printed papers with AI, and manage students, admit cards, marks & result cards — all in one place.",
              )}
            </p>

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white/95">
                <ShieldCheck className="size-3.5 text-emerald-300" />
                {t("Play–12 NCTB Curricula")}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white/95">
                <ScanLine className="size-3.5 text-emerald-300" />
                {t("AI Paper & QR Scan")}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-white/95">
                <Printer className="size-3.5 text-emerald-300" />
                {t("Booklet & Divided Print")}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button
                asChild
                size="lg"
                className="rounded-lg bg-white text-[#1a4307] hover:bg-emerald-50"
              >
                <a href="#checkout">
                  {t("Choose Plan & Purchase")}
                  <ArrowRight className="size-4" />
                </a>
              </Button>
              {isLoggedIn ? (
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="rounded-lg border-white/30 bg-white/10 text-white hover:bg-white/20"
                >
                  <Link href={dashboardHref}>
                    <LayoutDashboard className="size-4" />
                    {t("Dashboard")}
                  </Link>
                </Button>
              ) : (
                <Button
                  asChild
                  size="lg"
                  variant="outline"
                  className="rounded-lg border-white/30 bg-white/10 text-white hover:bg-white/20"
                >
                  <Link href="/login">{t("Login / Register")}</Link>
                </Button>
              )}
            </div>
          </div>

          <div className="min-w-0 text-foreground">
            <PaperPreviewShowcase />
          </div>
        </div>
      </section>

      <main className="mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-16 px-4 py-12 sm:gap-20 sm:px-6 sm:py-20">
        {/* Split Showcase: Exam & Result Ecosystem */}
        <section className="grid items-center gap-10 lg:grid-cols-2">
          <div className="relative rounded-2xl border border-border/70 bg-surface/60 p-6 sm:p-8">
            <div className="rounded-xl border border-border/70 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between border-b border-border/60 pb-3">
                <div>
                  <p className="text-xs font-semibold text-brand">
                    {t("ACADEMIC TRANSCRIPT")}
                  </p>
                  <p className="text-sm font-bold">{t("Class 9 · Science")}</p>
                </div>
                <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">
                  GPA 4.88 · A
                </span>
              </div>
              <div className="mt-3 space-y-2 text-xs">
                <div className="flex items-center justify-between rounded-lg bg-surface/70 px-3 py-2">
                  <span>{t("Bangla 1st Paper (101)")}</span>
                  <span className="font-semibold tabular-nums">94 / 100 · A+</span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-surface/70 px-3 py-2">
                  <span>{t("Physics (136)")}</span>
                  <span className="font-semibold tabular-nums">86 / 100 · A+</span>
                </div>
                <div className="flex items-center justify-between rounded-lg bg-surface/70 px-3 py-2">
                  <span>{t("Higher Mathematics (126)")}</span>
                  <span className="font-semibold tabular-nums">82 / 100 · A+</span>
                </div>
              </div>
            </div>

            <div className="mt-4 flex items-center gap-3 rounded-xl border border-emerald-200 bg-white px-4 py-3 shadow-md sm:absolute sm:right-6 sm:-bottom-4 sm:mt-0 sm:max-w-xs">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white">
                <CheckCircle2 className="size-4" />
              </span>
              <div className="text-xs">
                <p className="font-semibold text-foreground">
                  {t("Results & Admit Cards Ready")}
                </p>
                <p className="text-muted-foreground">
                  {t("1-up Portrait & 2-up Landscape PDF")}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-4">
            <Badge variant="brand">{t("BUILT FOR BANGLADESHI INSTITUTIONS")}</Badge>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {t("One Unified Platform for Question Papers, Scanning & Results")}
            </h2>
            <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-5 text-sm leading-relaxed text-muted-foreground">
              {t(
                "Instead of juggling Word files, external PDF mergers, spreadsheets for marks, and manual result sheets, your teachers and exam controllers collaborate in one clean workspace — with Bengali & English support, NCTB subject ordering, board codes, and instant PDF exports.",
              )}
            </div>
          </div>
        </section>

        {/* Core Features Bento (2 + Center + 2) */}
        <section id="features" className="scroll-mt-20 space-y-8">
          <div className="space-y-2 text-center">
            <span className="text-xs font-semibold tracking-wider text-brand uppercase">
              {t("OUR FEATURES")}
            </span>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {t("Your Gateway to Hassle-Free Exam Management")}
            </h2>
          </div>

          <div className="grid items-stretch gap-4 lg:grid-cols-3">
            <div className="flex flex-col gap-4">
              {coreFeatures.slice(0, 2).map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className={`flex flex-1 flex-col gap-2.5 rounded-2xl border p-5 transition hover:shadow-sm ${feat.tone}`}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex size-10 shrink-0 items-center justify-center rounded-xl shadow-2xs ${feat.iconTone}`}
                      >
                        <Icon className="size-5" />
                      </span>
                      <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                        {feat.eyebrow}
                      </span>
                    </div>
                    <h3 className="text-base font-semibold">{feat.title}</h3>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {feat.desc}
                    </p>
                  </div>
                );
              })}
            </div>

            {/* Center Visual Card */}
            <div className="flex flex-col justify-between rounded-2xl border border-emerald-200/80 bg-gradient-to-b from-[#1a3e07] to-[#2b6313] p-6 text-white shadow-sm">
              <div className="space-y-2 text-center">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold">
                  <Printer className="size-3.5" />
                  {t("3 PRINT MODES")}
                </span>
                <h3 className="text-lg font-bold">
                  {t("General · Booklet · Divided")}
                </h3>
                <p className="text-xs text-emerald-100/85">
                  {t(
                    "Auto-paginated columns, custom margins, and cutting guides ready for any school printer.",
                  )}
                </p>
              </div>

              <div className="my-6 grid grid-cols-2 gap-3 rounded-xl border border-white/15 bg-white/10 p-3 backdrop-blur-xs">
                <div className="rounded-lg bg-white p-2.5 text-foreground shadow-xs">
                  <div className="h-1.5 w-12 rounded bg-brand/70" />
                  <div className="mt-2 space-y-1">
                    <div className="h-1 w-full rounded bg-neutral-200" />
                    <div className="h-1 w-4/5 rounded bg-neutral-200" />
                    <div className="h-1 w-5/6 rounded bg-neutral-200" />
                  </div>
                  <p className="mt-2 text-[9px] font-semibold text-muted-foreground">
                    {t("Page 4 / Left")}
                  </p>
                </div>
                <div className="rounded-lg bg-white p-2.5 text-foreground shadow-xs">
                  <div className="h-1.5 w-12 rounded bg-brand/70" />
                  <div className="mt-2 space-y-1">
                    <div className="h-1 w-full rounded bg-neutral-200" />
                    <div className="h-1 w-4/5 rounded bg-neutral-200" />
                    <div className="h-1 w-5/6 rounded bg-neutral-200" />
                  </div>
                  <p className="mt-2 text-[9px] font-semibold text-muted-foreground">
                    {t("Page 1 / Right")}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-emerald-100/90">
                <span>{t("A4 · A3 · A5 · Letter · Legal")}</span>
                <span className="font-semibold text-white">8pt – 20pt</span>
              </div>
            </div>

            <div className="flex flex-col gap-4">
              {coreFeatures.slice(2, 4).map((feat) => {
                const Icon = feat.icon;
                return (
                  <div
                    key={feat.title}
                    className={`flex flex-1 flex-col gap-2.5 rounded-2xl border p-5 transition hover:shadow-sm ${feat.tone}`}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex size-10 shrink-0 items-center justify-center rounded-xl shadow-2xs ${feat.iconTone}`}
                      >
                        <Icon className="size-5" />
                      </span>
                      <span className="text-[11px] font-bold tracking-wider text-muted-foreground uppercase">
                        {feat.eyebrow}
                      </span>
                    </div>
                    <h3 className="text-base font-semibold">{feat.title}</h3>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {feat.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Why We're Better Than Others */}
        <section id="why-us" className="scroll-mt-20 space-y-8">
          <div className="space-y-2 text-center">
            <span className="text-xs font-semibold tracking-wider text-brand uppercase">
              {t("WHY CHOOSE US")}
            </span>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {t("Why We're Better Than Generic Tools & Manual Typing")}
            </h2>
            <p className="mx-auto max-w-2xl text-sm text-muted-foreground">
              {t(
                "Purpose-built for Bangladeshi schools, colleges, and coaching centres — from complex math typography to board-ready result cards.",
              )}
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {advantages.map((adv) => {
              const Icon = adv.icon;
              return (
                <div
                  key={adv.title}
                  className={`flex flex-col gap-3 rounded-2xl border p-5 ${adv.tone}`}
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`flex size-9 shrink-0 items-center justify-center rounded-xl ${adv.iconTone}`}
                    >
                      <Icon className="size-4" />
                    </span>
                    <span className="text-[10px] font-bold tracking-wider text-muted-foreground uppercase">
                      {adv.eyebrow}
                    </span>
                  </div>
                  <h3 className="text-sm font-bold">{adv.title}</h3>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {adv.desc}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Comparison Table */}
          <Card className="w-full min-w-0 overflow-x-auto rounded-2xl border border-border/80 bg-white p-0 shadow-xs">
            <table className="w-full min-w-[640px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border/70 bg-surface/60 text-left text-xs">
                  <th className="px-5 py-3.5 font-semibold text-muted-foreground">
                    {t("Capability")}
                  </th>
                  <th className="bg-emerald-50/70 px-5 py-3.5 text-center font-bold text-brand">
                    {branding.name}
                  </th>
                  <th className="px-5 py-3.5 text-center font-semibold text-muted-foreground">
                    {t("Manual Typing (Word)")}
                  </th>
                  <th className="px-5 py-3.5 text-center font-semibold text-muted-foreground">
                    {t("Generic Quiz Apps")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {comparisonRows.map((row) => (
                  <tr key={row.feature} className="hover:bg-surface/30">
                    <td className="px-5 py-3 text-xs font-medium sm:text-sm">
                      {row.feature}
                    </td>
                    <td className="bg-emerald-50/40 px-5 py-3 text-center">
                      {renderCellStatus(row.us)}
                    </td>
                    <td className="px-5 py-3 text-center">
                      {renderCellStatus(row.manual)}
                    </td>
                    <td className="px-5 py-3 text-center">
                      {renderCellStatus(row.generic)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="scroll-mt-20 space-y-6">
          <div className="space-y-1.5 text-center">
            <Badge variant="muted">{t("Simple Workflow")}</Badge>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {t("From Setup to Printed Papers & Result Cards")}
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((step) => (
              <Card
                key={step.num}
                className="relative space-y-2 rounded-2xl border-border/70 bg-white p-5"
              >
                <span className="font-mono text-2xl font-bold text-brand/30">
                  {step.num}
                </span>
                <h3 className="text-base font-semibold">{step.title}</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {step.desc}
                </p>
              </Card>
            ))}
          </div>
        </section>

        {/* Mid-Page Dark Emerald Banner */}
        <section className="flex flex-col items-start justify-between gap-6 rounded-2xl bg-gradient-to-r from-[#142e05] via-[#214b0b] to-[#2e6c16] px-6 py-8 text-white shadow-md sm:flex-row sm:items-center sm:px-10">
          <div className="space-y-1">
            <span className="text-xs font-semibold tracking-wider text-emerald-200 uppercase">
              {t("COMPLETE EXAM SUITE")}
            </span>
            <h2 className="text-xl font-bold tracking-tight sm:text-2xl">
              {t("Prepare papers faster and publish error-free results.")}
            </h2>
          </div>
          <Button
            asChild
            size="lg"
            className="shrink-0 rounded-lg bg-white text-[#1a4307] hover:bg-emerald-50"
          >
            <a href="#checkout">
              {t("Configure Your Plan")}
              <ArrowRight className="size-4" />
            </a>
          </Button>
        </section>

        {/* Pricing Table */}
        <section id="pricing" className="scroll-mt-20 space-y-6">
          <div className="space-y-1.5 text-center">
            <Badge variant="brand">{t("Transparent Pricing")}</Badge>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {t("Plans & Pricing")}
            </h2>
            <p className="mx-auto max-w-2xl text-sm text-muted-foreground">
              {t(
                "Choose a yearly class-group bundle, pick individual classes or subjects, or pay per paper set.",
              )}
            </p>
          </div>

          <Card className="w-full min-w-0 overflow-x-auto rounded-2xl border-border/80 bg-white p-4 shadow-xs sm:p-5">
            <table className="w-full min-w-[700px] border-collapse text-sm">
              <thead>
                <tr className="border-b border-border/70 text-left text-xs text-muted-foreground">
                  <th className="py-2.5 pr-4 font-semibold">{t("Tier")}</th>
                  {CLASS_GROUP_KEYS.map((g) => (
                    <th key={g} className="px-3 py-2.5 font-semibold">
                      {CLASS_GROUP_LABEL[g]}
                    </th>
                  ))}
                  <th className="px-3 py-2.5 font-semibold">{t("Result Card")}</th>
                  <th className="px-3 py-2.5 font-semibold">{t("Service Fee")}</th>
                  <th className="px-3 py-2.5 font-semibold">{t("Play–10")}</th>
                  <th className="pl-3 py-2.5 font-semibold">{t("All")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {PLAN_TIER_KEYS.map((tier) => (
                  <tr
                    key={tier}
                    className={
                      tier === "STANDARD" ? "bg-brand-50/40" : undefined
                    }
                  >
                    <td className="py-3.5 pr-4 font-semibold">
                      <div className="flex items-center gap-2">
                        <span>{PLAN_TIER_LABEL[tier]}</span>
                        {tier === "STANDARD" ? (
                          <Badge variant="brand">{t("Popular")}</Badge>
                        ) : null}
                      </div>
                    </td>
                    {CLASS_GROUP_KEYS.map((g) => {
                      const lim = pricingConfig.tiers[tier].limits[g];
                      return (
                        <td key={g} className="px-3 py-3.5">
                          <div className="font-semibold tabular-nums">
                            ৳
                            {pricingConfig.tiers[tier].prices[
                              g
                            ].toLocaleString("en-US")}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {lim.papers === null ? t("Unlimited") : lim.papers}{" "}
                            {t("papers")} ·{" "}
                            {lim.scans === null ? t("Unlimited") : lim.scans}{" "}
                            {t("scans")}
                          </div>
                        </td>
                      );
                    })}
                    <td className="px-3 py-3.5 tabular-nums">
                      ৳{pricingConfig.resultCardPriceBdt.toLocaleString("en-US")}
                    </td>
                    <td className="px-3 py-3.5 tabular-nums">
                      ৳{pricingConfig.serviceFeeBdt.toLocaleString("en-US")}
                    </td>
                    <td className="px-3 py-3.5 font-medium tabular-nums">
                      ৳
                      {calculateBundlePriceBdt(
                        pricingConfig,
                        tier,
                        ["PLAY_5", "SIX_10"],
                        false,
                      ).toLocaleString("en-US")}
                    </td>
                    <td className="pl-3 py-3.5 font-bold tabular-nums text-brand">
                      ৳
                      {calculateBundlePriceBdt(
                        pricingConfig,
                        tier,
                        ["PLAY_5", "SIX_10", "ELEVEN_12"],
                        true,
                      ).toLocaleString("en-US")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* A-la-carte highlights */}
            <div className="mt-5 grid gap-3 border-t border-border/60 pt-5 sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-muted/20 p-3">
                <Ticket className="size-5 shrink-0 text-brand" />
                <div>
                  <div className="text-xs text-muted-foreground">
                    {t("Per Set Question")}
                  </div>
                  <div className="text-sm font-bold tabular-nums">
                    ৳{pricingConfig.perSetQuestionPriceBdt}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-muted/20 p-3">
                <Layers className="size-5 shrink-0 text-brand" />
                <div>
                  <div className="text-xs text-muted-foreground">
                    {t("Per Subject Play–12")}
                  </div>
                  <div className="text-sm font-bold tabular-nums">
                    ৳{pricingConfig.perSubjectPriceBdt}/{t("yr")}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-muted/20 p-3">
                <FileSpreadsheet className="size-5 shrink-0 text-brand" />
                <div>
                  <div className="text-xs text-muted-foreground">
                    {t("Per Class Play–5")}
                  </div>
                  <div className="text-sm font-bold tabular-nums">
                    ৳{pricingConfig.perClassPlay5PriceBdt}/{t("yr")}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-3 rounded-xl border border-border/70 bg-muted/20 p-3">
                <GraduationCap className="size-5 shrink-0 text-brand" />
                <div>
                  <div className="text-xs text-muted-foreground">
                    {t("Per Class 6–12")}
                  </div>
                  <div className="text-sm font-bold tabular-nums">
                    ৳{pricingConfig.perClass6To12PriceBdt}/{t("yr")}
                  </div>
                </div>
              </div>
            </div>
          </Card>
        </section>

        {/* Interactive Checkout */}
        <section id="checkout" className="scroll-mt-20 space-y-4">
          <div className="space-y-1 text-center">
            <h2 className="text-2xl font-bold tracking-tight">
              {t("Configure Your Plan & Checkout")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {t(
                "Calculate your exact price below and submit your purchase — register or sign in right from checkout.",
              )}
            </p>
          </div>
          <PlanCalculator
            pricingConfig={pricingConfig}
            classes={calculatorClasses}
            piprapayEnabled={paymentProviders.PIPRAPAY.configured()}
            isAuthenticated={isLoggedIn}
          />
        </section>

        {/* FAQ */}
        <section id="faq" className="scroll-mt-20 space-y-5">
          <div className="space-y-1 text-center">
            <h2 className="text-2xl font-bold tracking-tight">
              {t("Frequently Asked Questions")}
            </h2>
          </div>
          <div className="mx-auto max-w-3xl">
            <LandingFaq />
          </div>
        </section>
      </main>

      {/* Dark Forest Footer */}
      <footer className="bg-[#0d1f04] text-emerald-50">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5 font-semibold text-white">
              {branding.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={branding.logoUrl}
                  alt={branding.name}
                  className="h-10 w-auto max-w-[180px] rounded-lg bg-white px-2 py-1 object-contain"
                />
              ) : (
                <span>{branding.name}</span>
              )}
            </div>
            <p className="text-xs leading-relaxed text-emerald-100/75">
              {t(
                "Smart question paper builder, AI paper scanner, and exam result card management for educational institutions.",
              )}
            </p>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="font-semibold text-white">{t("Product")}</div>
            <ul className="space-y-1.5 text-xs text-emerald-100/75">
              <li>
                <a href="#features" className="hover:text-white">
                  {t("Features")}
                </a>
              </li>
              <li>
                <a href="#why-us" className="hover:text-white">
                  {t("Why Us")}
                </a>
              </li>
              <li>
                <a href="#how-it-works" className="hover:text-white">
                  {t("How it works")}
                </a>
              </li>
              <li>
                <a href="#pricing" className="hover:text-white">
                  {t("Plans & Pricing")}
                </a>
              </li>
              <li>
                <a href="#faq" className="hover:text-white">
                  {t("FAQ")}
                </a>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="font-semibold text-white">{t("Account")}</div>
            <ul className="space-y-1.5 text-xs text-emerald-100/75">
              {isLoggedIn ? (
                <li>
                  <Link href={dashboardHref} className="hover:text-white">
                    {t("Dashboard")}
                  </Link>
                </li>
              ) : (
                <li>
                  <Link href="/login" className="hover:text-white">
                    {t("Login / Register")}
                  </Link>
                </li>
              )}
              <li>
                <a href="#checkout" className="hover:text-white">
                  {t("Checkout")}
                </a>
              </li>
              <li>
                <Link href="/settings/subscription" className="hover:text-white">
                  {t("Subscription & Billing")}
                </Link>
              </li>
            </ul>
          </div>

          <div className="space-y-2.5 text-sm">
            <div className="font-semibold text-white">
              {t("Support & Social")}
            </div>
            <ul className="space-y-2 text-xs text-emerald-100/75">
              <li>
                <a
                  href={PUBLIC_SOCIAL_LINKS.whatsapp}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 hover:text-white"
                >
                  <WhatsAppIcon className="size-4 text-[#25D366]" />
                  <span>
                    {t("WhatsApp Support")} ({PUBLIC_SOCIAL_LINKS.whatsappDisplay})
                  </span>
                </a>
              </li>
              <li>
                <a
                  href={PUBLIC_SOCIAL_LINKS.youtube}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 hover:text-white"
                >
                  <YouTubeIcon className="size-4 text-red-400" />
                  <span>{t("YouTube")}</span>
                </a>
              </li>
              <li>
                <a
                  href={PUBLIC_SOCIAL_LINKS.facebook}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 hover:text-white"
                >
                  <FacebookIcon className="size-4 text-sky-400" />
                  <span>{t("Facebook")}</span>
                </a>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10 py-4 text-center text-xs text-emerald-100/60">
          © {new Date().getFullYear()} {branding.name}. {t("All rights reserved.")}
        </div>
      </footer>

      <WhatsAppFloatingButton label={t("WhatsApp Support")} />
    </div>
  );
}
