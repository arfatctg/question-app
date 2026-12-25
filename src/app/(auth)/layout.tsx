import Image from "next/image";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import {
  FacebookIcon,
  PUBLIC_SOCIAL_LINKS,
  WhatsAppFloatingButton,
  WhatsAppIcon,
  YouTubeIcon,
} from "@/components/public/social-support";
import { getT } from "@/i18n/server";
import { getBranding } from "@/lib/branding";

export default async function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const [branding, t] = await Promise.all([getBranding(), getT()]);
  const highlights = [
    t("Class → subject → lesson question banks"),
    t("Drag-to-order paper builder with live preview"),
    t("CQ and MCQ papers, ready to export"),
  ];
  return (
    <div className="min-h-screen p-3 sm:p-4 lg:p-6">
      <div className="mx-auto flex min-h-[calc(100vh-1.5rem)] w-full max-w-[1440px] gap-4 sm:min-h-[calc(100vh-2rem)] lg:gap-6">
        <aside className="relative hidden w-[46%] max-w-[620px] shrink-0 flex-col justify-between overflow-hidden rounded-panel bg-brand p-10 text-brand-foreground lg:flex xl:p-14">
          <div
            aria-hidden
            className="pointer-events-none absolute -top-24 -right-24 size-80 rounded-full border border-white/15"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -right-10 bottom-10 size-[420px] rounded-full bg-white/5"
          />

          <div className="relative">
            {/* The wordmark is dark, so it sits on its own white chip. */}
            <Link
              href="/login"
              className="inline-flex items-center rounded-2xl bg-white px-4 py-2.5"
            >
              <Image
                src={branding.logoUrl}
                alt={branding.name}
                width={198}
                height={42}
                unoptimized
                priority
                className="h-9 w-auto max-w-[210px] object-contain"
              />
            </Link>
            <p className="mt-14 text-4xl leading-[1.15] font-semibold tracking-tight xl:text-5xl">
              {t("Every exam paper,")}
              <br />
              {t("built in minutes.")}
            </p>
            <p className="mt-5 max-w-sm text-base text-white/75">
              {t(
                "One shared question bank for your whole institution — organised by class, subject and lesson.",
              )}
            </p>
            <p className="mt-3 font-bengali text-lg text-white/85">
              প্রশ্নপত্র তৈরি হোক সহজে, সংগঠিতভাবে।
            </p>
          </div>

          <div className="relative mt-12 space-y-6">
            <ul className="flex flex-col gap-3">
              {highlights.map((item) => (
                <li key={item} className="flex items-center gap-3 text-sm text-white/85">
                  <CheckCircle2 className="size-4 shrink-0 text-white/60" />
                  {item}
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap items-center gap-2 border-t border-white/15 pt-5 text-xs text-white/85">
              <a
                href={PUBLIC_SOCIAL_LINKS.whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 transition hover:bg-white/20"
              >
                <WhatsAppIcon className="size-3.5 text-[#25D366]" />
                <span>{t("WhatsApp Support")}</span>
              </a>
              <a
                href={PUBLIC_SOCIAL_LINKS.youtube}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 transition hover:bg-white/20"
              >
                <YouTubeIcon className="size-3.5 text-red-300" />
                <span>{t("YouTube")}</span>
              </a>
              <a
                href={PUBLIC_SOCIAL_LINKS.facebook}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 transition hover:bg-white/20"
              >
                <FacebookIcon className="size-3.5 text-sky-300" />
                <span>{t("Facebook")}</span>
              </a>
            </div>
          </div>
        </aside>

        <main className="flex min-w-0 flex-1 items-center justify-center rounded-panel bg-surface px-5 py-10 sm:px-10 sm:py-14">
          <div className="w-full max-w-[430px]">
            <div className="mb-8 lg:hidden">
              <Link href="/login" className="inline-flex items-center">
                <Image
                  src={branding.logoUrl}
                  alt={branding.name}
                  width={198}
                  height={42}
                  unoptimized
                  className="h-8 w-auto max-w-[190px] object-contain"
                />
              </Link>
            </div>
            {children}

            <div className="mt-8 flex flex-wrap items-center justify-center gap-3 border-t border-border/60 pt-5 text-xs text-muted-foreground lg:hidden">
              <a
                href={PUBLIC_SOCIAL_LINKS.whatsapp}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 hover:text-foreground"
              >
                <WhatsAppIcon className="size-3.5 text-[#25D366]" />
                <span>{t("WhatsApp Support")}</span>
              </a>
              <span>·</span>
              <a
                href={PUBLIC_SOCIAL_LINKS.youtube}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 hover:text-foreground"
              >
                <YouTubeIcon className="size-3.5 text-red-500" />
                <span>{t("YouTube")}</span>
              </a>
              <span>·</span>
              <a
                href={PUBLIC_SOCIAL_LINKS.facebook}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 hover:text-foreground"
              >
                <FacebookIcon className="size-3.5 text-sky-600" />
                <span>{t("Facebook")}</span>
              </a>
            </div>
          </div>
        </main>
      </div>

      <WhatsAppFloatingButton label={t("WhatsApp Support")} />
    </div>
  );
}
