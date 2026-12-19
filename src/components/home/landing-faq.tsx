"use client";

import * as React from "react";
import { ChevronDown } from "lucide-react";
import { useT } from "@/i18n/client";

const FAQ_KEYS = [
  {
    q: "Can we create question papers without buying a yearly bundle?",
    a: "Yes. You can purchase Pay-Per-Paper credits (৳25 per paper set) or pick only the specific classes or subjects you need under the Custom tab with zero service fee.",
  },
  {
    q: "How do Play–5, 6–10, and 11–12 limits work in a Bundle plan?",
    a: "Each class group has its own separate yearly Question Paper and AI Scan allowance. For example, Standard Play–10 gives 300 papers + 150 scans for Play–5 AND 400 papers + 200 scans for 6–10.",
  },
  {
    q: "Is My Library question storage limited?",
    a: "No. On all modular plans, saving questions to My Library is unlimited.",
  },
  {
    q: "What does the Result Card module include?",
    a: "It unlocks Student Management, QR Phone Camera Student List Import, Admit Cards (EN/BN), Bulk Marks Entry, Tabulation & PDF Result Cards, and Automatic Year-End Promotion.",
  },
  {
    q: "How do we pay and activate a plan?",
    a: "Select your plan or credits in the checkout calculator below, submit your bKash/Nagad/Bank Transaction ID (or pay online via PipraPay when enabled), and your account is activated right after verification.",
  },
] as const;

export function LandingFaq() {
  const t = useT();
  const [openIndex, setOpenIndex] = React.useState<number | null>(0);

  return (
    <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border border-border/80 bg-white">
      {FAQ_KEYS.map((item, idx) => {
        const isOpen = openIndex === idx;
        return (
          <div key={item.q}>
            <button
              type="button"
              onClick={() => setOpenIndex(isOpen ? null : idx)}
              className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold transition-colors hover:bg-muted/20"
            >
              <span>{t(item.q)}</span>
              <ChevronDown
                className={`size-4 shrink-0 text-muted-foreground transition-transform duration-200 ${
                  isOpen ? "rotate-180" : ""
                }`}
              />
            </button>
            {isOpen ? (
              <div className="px-5 pb-4 text-sm leading-relaxed text-muted-foreground">
                {t(item.a)}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
