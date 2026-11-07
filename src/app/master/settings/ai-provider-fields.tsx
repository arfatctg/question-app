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
      <Field label="Provider" htmlFor="provider">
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
        label="Model"
        htmlFor="model"
        hint={
          suggestedModel
            ? `Default for ${selected?.label}: ${suggestedModel}. PDF files work with Anthropic and OpenRouter.`
            : "PDF files work with Anthropic and OpenRouter; OpenAI, DeepSeek and Google read page images."
        }
      >
        <Input
          id="model"
          name="model"
          placeholder={suggestedModel || "enter the model id"}
          value={model}
          onChange={(event) => setModel(event.target.value)}
          required
        />
      </Field>
    </>
  );
}
