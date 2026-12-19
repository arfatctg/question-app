import Link from "next/link";
import {
  ArrowRight,
  BookOpenCheck,
  Calculator,
  Database,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  Layers,
  LayoutDashboard,
  LogIn,
  Printer,
  ScanLine,
  ShieldCheck,
  Sparkles,
  Ticket,
} from "lucide-react";
import { auth } from "@/auth";
import { LandingFaq } from "@/components/home/landing-faq";
import { PaperPreviewShowcase } from "@/components/home/paper-preview-showcase";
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
          orderBy: { subject: { name: "asc" } },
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

  const features = [
    {
      icon: FileText,
      title: t("Visual & Card Paper Builder"),
      desc: t(
        "Build CQ, MCQ, and Mixed papers with drag-and-drop reordering, part dividers, and live visual editing.",
      ),
    },
    {
      icon: Printer,
      title: t("Booklet, Divided & General Print"),
      desc: t(
        "Print 4-page landscape booklets, 2-up divided sheets with cutting guides, or standard multi-column layouts.",
      ),
    },
    {
      icon: ScanLine,
      title: t("AI Paper Scan"),
      desc: t(
        "Upload photos or PDFs of printed papers and extract structured questions directly into your library or paper.",
      ),
    },
    {
      icon: Calculator,
      title: t("Math Equations & Tables"),
      desc: t(
        "Full support for fractions, powers, roots, symbols, and structured table questions in editor, AI scan, and print.",
      ),
    },
    {
      icon: Database,
      title: t("Unlimited My Library & Global Bank"),
      desc: t(
        "Save unlimited questions to your institution library and browse curriculum-aligned NCTB questions.",
      ),
    },
    {
      icon: GraduationCap,
      title: t("Complete Result Card System"),
      desc: t(
        "Bulk student import via CSV or QR phone camera, admit cards, bulk marks entry, PDF results & yearly promotion.",
      ),
    },
  ];

  const steps = [
    {
      num: "01",
      title: t("Pick a plan or credits"),
      desc: t(
        "Choose a yearly bundle, pick individual classes or subjects, or buy pay-per-paper credits at ৳25/set.",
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

  return (
    <div className="min-h-screen bg-surface text-foreground">
      {/* Sticky Glassmorphic Header */}
      <header className="sticky top-0 z-40 border-b border-border/60 bg-background/80 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5 font-semibold">
            <span className="flex size-9 items-center justify-center rounded-xl bg-brand text-white shadow-xs">
              <BookOpenCheck className="size-5" />
            </span>
            <span className="text-base tracking-tight">{branding.name}</span>
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium text-muted-foreground md:flex">
            <a href="#features" className="transition-colors hover:text-foreground">
              {t("Features")}
            </a>
            <a href="#how-it-works" className="transition-colors hover:text-foreground">
              {t("How it works")}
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

          <div className="flex items-center gap-2">
            {isLoggedIn ? (
              <Button asChild variant="brand" size="sm">
                <Link href={dashboardHref}>
                  <LayoutDashboard className="size-4" />
                  {t("Dashboard")}
                </Link>
              </Button>
            ) : (
              <Button asChild variant="brand" size="sm">
                <Link href="/login">
                  <LogIn className="size-4" />
                  {t("Login / Register")}
                </Link>
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-16 px-4 py-10 sm:gap-20 sm:px-6 sm:py-16">
        {/* Hero */}
        <section className="relative grid items-center gap-10 lg:grid-cols-[1.05fr_0.95fr]">
          <div className="flex flex-col items-start gap-5 text-left">
            <Badge variant="brand" className="gap-1.5 px-3 py-1">
              <Sparkles className="size-3.5" />
              {t("For Schools, Colleges, Madrasahs & Coaching")}
            </Badge>
            <h1 className="text-3xl font-bold tracking-tight sm:text-5xl sm:leading-[1.12]">
              {t("Create Board-Ready Question Papers & Exam Results in Minutes")}
            </h1>
            <p className="max-w-xl text-sm leading-relaxed text-muted-foreground sm:text-base">
              {t(
                "Build CQ, MCQ & Mixed papers from NCTB curricula, scan printed papers with AI, and manage students, admit cards, marks & result cards — all in one place.",
              )}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button asChild variant="brand" size="lg">
                <a href="#checkout">
                  {t("Choose Plan & Purchase")}
                  <ArrowRight className="size-4" />
                </a>
              </Button>
              {isLoggedIn ? (
                <Button asChild variant="outline" size="lg">
                  <Link href={dashboardHref}>
                    <LayoutDashboard className="size-4" />
                    {t("Dashboard")}
                  </Link>
                </Button>
              ) : (
                <Button asChild variant="outline" size="lg">
                  <Link href="/login">{t("Login / Register")}</Link>
                </Button>
              )}
            </div>

            {/* Quick Trust Stats */}
            <div className="grid w-full grid-cols-2 gap-3 pt-3 sm:grid-cols-4">
              <div className="rounded-xl border border-border/70 bg-white/80 px-3 py-2.5">
                <div className="text-base font-bold text-brand">Play–12</div>
                <div className="text-xs text-muted-foreground">{t("All Classes")}</div>
              </div>
              <div className="rounded-xl border border-border/70 bg-white/80 px-3 py-2.5">
                <div className="text-base font-bold text-brand">3 Modes</div>
                <div className="text-xs text-muted-foreground">{t("Print Layouts")}</div>
              </div>
              <div className="rounded-xl border border-border/70 bg-white/80 px-3 py-2.5">
                <div className="text-base font-bold text-brand">AI Scan</div>
                <div className="text-xs text-muted-foreground">{t("Photo & PDF")}</div>
              </div>
              <div className="rounded-xl border border-border/70 bg-white/80 px-3 py-2.5">
                <div className="text-base font-bold text-brand">EN / BN</div>
                <div className="text-xs text-muted-foreground">{t("Bilingual UI")}</div>
              </div>
            </div>
          </div>

          <PaperPreviewShowcase />
        </section>

        {/* Features Grid */}
        <section id="features" className="scroll-mt-20 space-y-6">
          <div className="space-y-1.5 text-center">
            <Badge variant="muted">{t("Everything Your Institution Needs")}</Badge>
            <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
              {t("Built for Teachers, Exam Controllers & Admins")}
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((feat) => {
              const Icon = feat.icon;
              return (
                <Card
                  key={feat.title}
                  className="group space-y-3 border-border/70 bg-white/90 p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-md"
                >
                  <div className="flex size-10 items-center justify-center rounded-xl bg-brand-50 text-brand transition-colors group-hover:bg-brand group-hover:text-white">
                    <Icon className="size-5" />
                  </div>
                  <h3 className="text-base font-semibold">{feat.title}</h3>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {feat.desc}
                  </p>
                </Card>
              );
            })}
          </div>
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
                className="relative space-y-2 border-border/70 bg-white/90 p-5"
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

          <Card className="overflow-x-auto border-border/80 bg-white p-5 shadow-xs">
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
                <ShieldCheck className="size-5 shrink-0 text-brand" />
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

        {/* Bottom CTA */}
        <section className="rounded-3xl bg-brand px-6 py-10 text-center text-white shadow-lg sm:px-10">
          <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
            {t("Ready to Modernize Your Institution's Exams?")}
          </h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-white/85">
            {t(
              "Start with a Pay-Per-Paper credit or unlock a full yearly bundle in minutes.",
            )}
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button
              asChild
              size="lg"
              className="bg-white text-brand hover:bg-white/90"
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
                className="border-white/40 bg-transparent text-white hover:bg-white/10"
              >
                <Link href={dashboardHref}>{t("Go to Dashboard")}</Link>
              </Button>
            ) : (
              <Button
                asChild
                size="lg"
                variant="outline"
                className="border-white/40 bg-transparent text-white hover:bg-white/10"
              >
                <Link href="/login">{t("Login / Register")}</Link>
              </Button>
            )}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border/70 bg-white">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-3 sm:px-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2 font-semibold">
              <span className="flex size-8 items-center justify-center rounded-lg bg-brand text-white">
                <BookOpenCheck className="size-4" />
              </span>
              <span>{branding.name}</span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t(
                "Smart question paper builder, AI paper scanner, and exam result card management for educational institutions.",
              )}
            </p>
          </div>

          <div className="space-y-2 text-sm">
            <div className="font-semibold">{t("Product")}</div>
            <ul className="space-y-1.5 text-xs text-muted-foreground">
              <li>
                <a href="#features" className="hover:text-foreground">
                  {t("Features")}
                </a>
              </li>
              <li>
                <a href="#how-it-works" className="hover:text-foreground">
                  {t("How it works")}
                </a>
              </li>
              <li>
                <a href="#pricing" className="hover:text-foreground">
                  {t("Plans & Pricing")}
                </a>
              </li>
              <li>
                <a href="#faq" className="hover:text-foreground">
                  {t("FAQ")}
                </a>
              </li>
            </ul>
          </div>

          <div className="space-y-2 text-sm">
            <div className="font-semibold">{t("Account")}</div>
            <ul className="space-y-1.5 text-xs text-muted-foreground">
              {isLoggedIn ? (
                <li>
                  <Link href={dashboardHref} className="hover:text-foreground">
                    {t("Dashboard")}
                  </Link>
                </li>
              ) : (
                <li>
                  <Link href="/login" className="hover:text-foreground">
                    {t("Login / Register")}
                  </Link>
                </li>
              )}
              <li>
                <a href="#checkout" className="hover:text-foreground">
                  {t("Checkout")}
                </a>
              </li>
              <li>
                <Link
                  href="/settings/subscription"
                  className="hover:text-foreground"
                >
                  {t("Subscription & Billing")}
                </Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="border-t border-border/60 py-4 text-center text-xs text-muted-foreground">
          © {new Date().getFullYear()} {branding.name}. {t("All rights reserved.")}
        </div>
      </footer>
    </div>
  );
}
