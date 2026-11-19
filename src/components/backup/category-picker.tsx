"use client";

import { useId } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { useT } from "@/i18n/client";
import type { BackupCategoryKey } from "@/lib/backup/types";

export type CategoryChoice = {
  key: BackupCategoryKey;
  label: string;
  description: string;
  group: string;
  dependsOn: BackupCategoryKey[];
};

const GROUP_TITLES: Record<string, string> = {
  content: "Question content",
  staff: "People",
  settings: "Institute settings",
  global: "Platform content",
  institutions: "Institutes",
};

type CategoryPickerProps = {
  choices: CategoryChoice[];
  value: BackupCategoryKey[];
  onChange: (keys: BackupCategoryKey[]) => void;
  disabled?: boolean;
};

export function CategoryPicker({
  choices,
  value,
  onChange,
  disabled = false,
}: CategoryPickerProps) {
  const t = useT();
  const allId = useId();
  const selected = new Set(value);
  const universe = new Set(choices.map((choice) => choice.key));
  const all = choices.length > 0 && choices.every((choice) => selected.has(choice.key));
  const partial = value.length > 0 && !all;

  function toggle(key: BackupCategoryKey, next: boolean) {
    const picked = new Set(value);

    if (next) {
      picked.add(key);
      let grew = true;
      while (grew) {
        grew = false;
        for (const choice of choices) {
          if (!picked.has(choice.key)) continue;
          for (const dependency of choice.dependsOn) {
            if (universe.has(dependency) && !picked.has(dependency)) {
              picked.add(dependency);
              grew = true;
            }
          }
        }
      }
    } else {
      picked.delete(key);
      let shrank = true;
      while (shrank) {
        shrank = false;
        for (const choice of choices) {
          if (!picked.has(choice.key)) continue;
          const broken = choice.dependsOn.some(
            (dependency) => universe.has(dependency) && !picked.has(dependency),
          );
          if (broken) {
            picked.delete(choice.key);
            shrank = true;
          }
        }
      }
    }

    onChange(choices.filter((choice) => picked.has(choice.key)).map((choice) => choice.key));
  }

  const groups: { key: string; title: string; items: CategoryChoice[] }[] = [];
  for (const choice of choices) {
    let group = groups.find((entry) => entry.key === choice.group);
    if (!group) {
      group = {
        key: choice.group,
        title: GROUP_TITLES[choice.group] ?? choice.group,
        items: [],
      };
      groups.push(group);
    }
    group.items.push(choice);
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start gap-3 rounded-2xl border border-border bg-surface p-4">
        <Checkbox
          id={allId}
          checked={all}
          indeterminate={partial}
          disabled={disabled || choices.length === 0}
          onCheckedChange={(next) =>
            onChange(next === true ? choices.map((choice) => choice.key) : [])
          }
        />
        <div className="min-w-0">
          <label htmlFor={allId} className="cursor-pointer text-sm font-medium">
            {t("Everything")}
          </label>
          <p className="text-xs text-muted-foreground">
            {partial
              ? t("{ticked} of {total} categories ticked.", {
                  ticked: value.length,
                  total: choices.length,
                })
              : t("Tick or untick every category below at once.")}
          </p>
        </div>
      </div>

      {groups.map((group) => (
        <div key={group.key} className="flex flex-col gap-2">
          <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">
            {t.text(group.title)}
          </p>
          <div className="flex flex-col gap-2">
            {group.items.map((choice) => (
              <CategoryRow
                key={choice.key}
                choice={choice}
                checked={selected.has(choice.key)}
                disabled={disabled}
                onToggle={(next) => toggle(choice.key, next)}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function CategoryRow({
  choice,
  checked,
  disabled,
  onToggle,
}: {
  choice: CategoryChoice;
  checked: boolean;
  disabled: boolean;
  onToggle: (next: boolean) => void;
}) {
  const t = useT();
  const id = useId();

  return (
    <div className="flex items-start gap-3 rounded-2xl border border-border bg-white p-3">
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(next) => onToggle(next === true)}
      />
      <label htmlFor={id} className="min-w-0 cursor-pointer select-none">
        <span className="block text-sm font-medium">
          {t.text(choice.label)}
        </span>
        <span className="block text-xs leading-relaxed text-muted-foreground">
          {t.text(choice.description)}
        </span>
      </label>
    </div>
  );
}
