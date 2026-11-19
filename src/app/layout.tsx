import type { Metadata } from "next";
import localFont from "next/font/local";
import { Toaster } from "@/components/ui/toaster";
import { LocaleProvider } from "@/i18n/client";
import { getLocale, getT } from "@/i18n/server";
import { getBranding } from "@/lib/branding";
import "./globals.css";

// Every screen reads a session and tenant-scoped rows, so none of them may be
// prerendered: a build-time render would need the database and would bake one
// tenant's data into the output.
export const dynamic = "force-dynamic";

// Vendored rather than fetched from Google: the production build host has no
// outbound network, and next/font/google fails the build there. Both files are
// the variable-font subsets Google serves at weights 400-700.
const inter = localFont({
  src: "./fonts/inter-latin-var.woff2",
  weight: "400 700",
  variable: "--font-inter",
  display: "swap",
});

const notoSansBengali = localFont({
  src: "./fonts/noto-sans-bengali-var.woff2",
  weight: "400 700",
  variable: "--font-bengali",
  display: "swap",
});

export async function generateMetadata(): Promise<Metadata> {
  const [branding, t] = await Promise.all([getBranding(), getT()]);
  return {
    title: {
      default: branding.name,
      template: `%s · ${branding.name}`,
    },
    description: t(
      "Create, organise and print question papers — built for schools and coaching centres in Bangladesh.",
    ),
    applicationName: branding.name,
    icons: {
      icon: branding.faviconUrl,
      shortcut: branding.faviconUrl,
      apple: branding.faviconUrl,
    },
  };
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const locale = await getLocale();
  return (
    <html lang={locale}>
      <body className={`${inter.variable} ${notoSansBengali.variable}`}>
        <LocaleProvider locale={locale}>{children}</LocaleProvider>
        <Toaster />
      </body>
    </html>
  );
}
