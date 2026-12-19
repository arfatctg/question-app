import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { cn } from "@/lib/utils";

export const BACK_LINK_CLASS =
  "inline-flex w-fit items-center gap-1.5 rounded-lg border border-border bg-white px-3 py-1.5 text-xs font-semibold text-foreground shadow-xs transition hover:bg-surface";

export function BackLink({
  href,
  onClick,
  children,
  className,
}: {
  href?: string;
  onClick?: () => void;
  children: React.ReactNode;
  className?: string;
}) {
  if (href) {
    return (
      <Link href={href} className={cn(BACK_LINK_CLASS, className)}>
        <ArrowLeft className="size-3.5" />
        {children}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(BACK_LINK_CLASS, className)}
    >
      <ArrowLeft className="size-3.5" />
      {children}
    </button>
  );
}
