"use client";

import * as React from "react";
import { Field } from "@/components/master/form-fields";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useT } from "@/i18n/client";

export type VoiceProviderOption = {
  value: string;
  label: string;
  model: string;
  hint: string;
};

export function VoiceProviderFields({
  providers,
  provider: initialProvider,
  model: initialModel,
}: {
  providers: VoiceProviderOption[];
  provider: string;
  model: string;
}) {
  const t = useT();
  const [provider, setProvider] = React.useState(initialProvider);
  const [model, setModel] = React.useState(initialModel);

  const defaults = new Map(providers.map((item) => [item.value, item.model]));

  function changeProvider(next: string) {
    setProvider(next);
    // Model ids belong to one provider, so the old one never carries over.
    setModel(defaults.get(next) ?? "");
  }

  const selected = providers.find((item) => item.value === provider);

  return (
    <>
      <Field
        label={t("Provider")}
        htmlFor="voiceProvider"
        hint={selected?.hint ? t.text(selected.hint) : undefined}
      >
        <Select name="provider" value={provider} onValueChange={changeProvider}>
          <SelectTrigger id="voiceProvider">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {providers.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Field
        label={t("Model")}
        htmlFor="voiceModel"
        hint={t("Default for {provider}: {model}", {
          provider: selected?.label ?? t("this provider"),
          model: selected?.model ?? "",
        })}
      >
        <Input
          id="voiceModel"
          name="model"
          placeholder={selected?.model || t("enter the model id")}
          value={model}
          onChange={(event) => setModel(event.target.value)}
          required
        />
      </Field>
    </>
  );
}
