"use client";

import * as React from "react";
import { PenLine, ScanLine } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  QuestionComposer,
  type ComposerClass,
} from "./question-composer";
import { ScanPanel } from "./scan-panel";

type Tab = "write" | "scan";

export function AddWorkspace({
  classes,
  voiceEnabled,
  questionUsage,
  canScan,
  scanConfigured,
  scanQuota,
}: {
  classes: ComposerClass[];
  voiceEnabled: boolean;
  questionUsage: { used: number; limit: number | null };
  canScan: boolean;
  scanConfigured: boolean;
  scanQuota: {
    used: number;
    limit: number | null;
    remaining: number | null;
    resetsOn: string;
  };
}) {
  const [tab, setTab] = React.useState<Tab>("write");

  const tabs: { value: Tab; label: string; icon: typeof PenLine }[] = canScan
    ? [
        { value: "write", label: "Write a question", icon: PenLine },
        { value: "scan", label: "Scan a paper", icon: ScanLine },
      ]
    : [{ value: "write", label: "Write a question", icon: PenLine }];

  return (
    <div className="flex flex-col gap-5">
      {canScan ? (
        <div
          className="inline-flex w-fit rounded-full bg-surface p-1"
          role="tablist"
          aria-label="How to add a question"
        >
          {tabs.map((item) => (
            <button
              key={item.value}
              type="button"
              role="tab"
              aria-selected={tab === item.value}
              onClick={() => setTab(item.value)}
              className={cn(
                "flex items-center gap-2 rounded-full px-5 py-2 text-sm transition",
                tab === item.value
                  ? "bg-white font-medium text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <item.icon className="size-4" />
              {item.label}
            </button>
          ))}
        </div>
      ) : null}

      <div role="tabpanel" hidden={tab !== "write"}>
        <QuestionComposer
          classes={classes}
          voiceEnabled={voiceEnabled}
          questionUsage={questionUsage}
        />
      </div>

      {canScan ? (
        <div role="tabpanel" hidden={tab !== "scan"}>
          <ScanPanel configured={scanConfigured} quota={scanQuota} />
        </div>
      ) : null}
    </div>
  );
}
