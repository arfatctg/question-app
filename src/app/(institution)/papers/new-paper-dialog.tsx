"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useLocale, useT } from "@/i18n/client";
import { createStandalonePaper } from "@/lib/paper-actions";

interface ClassOption {
  id: string;
  name: string;
  nameBn: string | null;
  level: number;
}

interface SubjectOption {
  id: string;
  name: string;
  nameBn: string | null;
}

export function NewPaperDialog({ classes }: { classes: ClassOption[] }) {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();

  const [open, setOpen] = React.useState(false);
  const [classId, setClassId] = React.useState<string>(classes[0]?.id ?? "");
  const [subjects, setSubjects] = React.useState<SubjectOption[]>([]);
  const [loadingSubjects, setLoadingSubjects] = React.useState(false);
  const [subjectId, setSubjectId] = React.useState<string>("");
  const [paperType, setPaperType] = React.useState<"CQ" | "MCQ" | "MIXED">("CQ");
  const [setName, setSetName] = React.useState("");
  const [title, setTitle] = React.useState("");
  const [pending, startTransition] = React.useTransition();

  const selectedClass = React.useMemo(
    () => classes.find((c) => c.id === classId) ?? null,
    [classes, classId],
  );
  const isPrimary = (selectedClass?.level ?? 10) <= 5;

  React.useEffect(() => {
    if (!open || !classId) return;
    let cancelled = false;
    setLoadingSubjects(true);
    fetch(`/api/taxonomy?classId=${encodeURIComponent(classId)}`)
      .then((res) => (res.ok ? res.json() : { subjects: [] }))
      .then((data: { subjects?: SubjectOption[] }) => {
        if (cancelled) return;
        const list = Array.isArray(data.subjects) ? data.subjects : [];
        setSubjects(list);
        setSubjectId((prev) =>
          list.some((s) => s.id === prev) ? prev : (list[0]?.id ?? ""),
        );
      })
      .catch(() => {
        if (!cancelled) {
          setSubjects([]);
          setSubjectId("");
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingSubjects(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, classId]);

  React.useEffect(() => {
    if (isPrimary) {
      setPaperType("MIXED");
    } else if (paperType === "MIXED") {
      setPaperType("CQ");
    }
  }, [isPrimary]); // eslint-disable-line react-hooks/exhaustive-deps

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!classId || !subjectId) {
      toast.error(t("Class and subject are required."));
      return;
    }
    startTransition(async () => {
      const res = await createStandalonePaper({
        classId,
        subjectId,
        paperType: isPrimary ? "MIXED" : paperType,
        setName,
        title,
      });
      if ("error" in res) {
        toast.error(res.error);
        return;
      }
      setOpen(false);
      router.push(`/papers/${res.paperId}/edit`);
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="brand" size="sm">
          <Plus className="size-4" />
          {t("New paper")}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("New paper")}</DialogTitle>
          <DialogDescription>
            {t("Create a question paper without linking it to an exam.")}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="standalone-class">{t("Class")}</Label>
            <Select value={classId} onValueChange={setClassId}>
              <SelectTrigger id="standalone-class">
                <SelectValue placeholder={t("Select class")} />
              </SelectTrigger>
              <SelectContent>
                {classes.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {locale === "bn" && c.nameBn ? c.nameBn : c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="standalone-subject">{t("Subject")}</Label>
            <Select
              value={subjectId}
              onValueChange={setSubjectId}
              disabled={loadingSubjects || subjects.length === 0}
            >
              <SelectTrigger id="standalone-subject">
                <SelectValue
                  placeholder={
                    loadingSubjects ? t("Loading…") : t("Select subject")
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {subjects.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {locale === "bn" && s.nameBn ? s.nameBn : s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label>{t("Paper type")}</Label>
            {isPrimary ? (
              <div className="rounded-lg border border-border/70 bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                {t("Mixed")}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2">
                {(["CQ", "MCQ", "MIXED"] as const).map((pt) => (
                  <button
                    key={pt}
                    type="button"
                    onClick={() => setPaperType(pt)}
                    className={`rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
                      paperType === pt
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border/70 bg-background text-muted-foreground hover:bg-muted/50"
                    }`}
                  >
                    {pt === "MIXED" ? t("Mixed") : pt}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="standalone-set">{t("Set name")}</Label>
              <Input
                id="standalone-set"
                value={setName}
                onChange={(e) => setSetName(e.target.value)}
                placeholder={t("e.g. Set A")}
                maxLength={40}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="standalone-title">{t("Title (optional)")}</Label>
              <Input
                id="standalone-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={t("Auto-generated if blank")}
                maxLength={120}
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
              disabled={pending}
            >
              {t("Cancel")}
            </Button>
            <Button
              type="submit"
              variant="brand"
              disabled={pending || !classId || !subjectId}
            >
              {pending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Plus className="size-4" />
              )}
              {t("Create paper")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
