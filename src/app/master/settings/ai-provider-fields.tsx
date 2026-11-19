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

export type AiProviderOption = {
  value: string;
  label: string;
  model: string;
};

export function AiProviderFields({
  providers,
  provider: initialProvider,
  model: initialModel,
}: {
  providers: AiProviderOption[];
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
  const suggestedModel = selected?.model ?? "";

  return (
    <>
      <Field label={t("Provider")} htmlFor="provider">
        <Select name="provider" value={provider} onValueChange={changeProvider}>
          <SelectTrigger id="provider">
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
        htmlFor="model"
        hint={
          suggestedModel
            ? t("Default for {provider}: {model}. It must accept image input to read book pages.", {
                provider: selected?.label ?? "",
                model: suggestedModel,
              })
            : t("Book pages are sent as images, so the model must accept image input.")
        }
      >
        <Input
          id="model"
          name="model"
          placeholder={suggestedModel || t("enter the model id")}
          value={model}
          onChange={(event) => setModel(event.target.value)}
          required
        />
      </Field>
    </>
  );
}
