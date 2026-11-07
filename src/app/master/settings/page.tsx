import type { Metadata } from "next";
import { Bot, Mic, Palette, Plug, Trash2 } from "lucide-react";
import { ActionForm } from "@/components/master/action-form";
import { Field, FormGrid } from "@/components/master/form-fields";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/page-header";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { db } from "@/lib/db";
import { bdt } from "@/lib/master-labels";
import {
    clearAiKey,
    clearVoiceKey,
    saveAiSettings,
    savePlatformSettings,
    saveVoiceSettings,
} from "@/lib/master-actions";
import { AiProviderFields, type AiProviderOption } from "./ai-provider-fields";
import { SettingsForm } from "./settings-form";
import { VoiceProviderFields } from "./voice-provider-fields";

export const metadata: Metadata = {
    title: "Master Settings",
};

const TIMEZONES = [
    "Asia/Dhaka",
    "Asia/Kolkata",
    "Asia/Karachi",
    "Asia/Kathmandu",
    "Asia/Dubai",
    "UTC",
];

const LOCALES = [
    { value: "bn", label: "Bangla (bn)" },
    { value: "en", label: "English (en)" },
];

const PROVIDERS: AiProviderOption[] = [
    { value: "anthropic", label: "Anthropic", model: "claude-sonnet-5-5" },
    { value: "openai", label: "OpenAI", model: "" },
    { value: "deepseek", label: "DeepSeek", model: "deepseek-flash" },
    { value: "openrouter", label: "OpenRouter", model: "google/gemini-3.8-flash" },
    { value: "google", label: "Google", model: "" },
];

const VOICE_PROVIDERS = [
    {
        value: "openai",
        label: "OpenAI",
        model: "whisper-1",
        hint: "Whisper handles Bangla and English dictation.",
    },
    {
        value: "google",
        label: "Google Cloud",
        model: "latest_long",
        hint: "Speech-to-Text v1 with automatic English and Bangla detection.",
    },
    {
        value: "gemini",
        label: "Google Gemini (AI Studio)",
        model: "gemini-3.5-flash-lite",
        hint: "Gemini transcribes the audio itself, so a free AI Studio key works. Create one at aistudio.google.com/apikey.",
    },
];

type Defaults = {
    platformName: string;
    supportEmail: string;
    defaultBrandColor: string;
    timezone: string;
    locale: string;
    defaultTrialDays: number;
    defaultPlanId: string;
};

type AiSettings = {
    provider: string;
    model: string;
    apiKeyLast4: string | null;
};

type VoiceSettings = {
    provider: string;
    model: string;
    apiKeyLast4: string | null;
};

export default async function MasterSettingsPage() {
    const [defaultsRow, aiRow, voiceRow, plans] = await Promise.all([
        db.platformSetting.findUnique({ where: { key: "platform.defaults" } }),
        db.platformSetting.findUnique({ where: { key: "platform.ai" } }),
        db.platformSetting.findUnique({ where: { key: "platform.voice" } }),
        db.plan.findMany({
            where: { isActive: true },
            orderBy: { priceBdt: "asc" },
            select: {
                id: true,
                name: true,
                priceBdt: true,
                durationDays: true,
            },
        }),
    ]);

    const stored = (defaultsRow?.value ?? {}) as Partial<Defaults>;
    const defaults: Defaults = {
        platformName: stored.platformName ?? "Question Paper",
        supportEmail: stored.supportEmail ?? "",
        defaultBrandColor: stored.defaultBrandColor ?? "#276500",
        timezone: stored.timezone ?? "Asia/Dhaka",
        locale: stored.locale ?? "bn",
        defaultTrialDays: stored.defaultTrialDays ?? 14,
        defaultPlanId: stored.defaultPlanId ?? "",
    };

    const aiStored = (aiRow?.value ?? {}) as Partial<
        Omit<AiSettings, "apiKeyLast4"> & { apiKeyLast4?: string }
    >;
    const aiProvider = PROVIDERS.some(
        (item) => item.value === aiStored.provider,
    )
        ? (aiStored.provider as string)
        : "anthropic";
    const ai: AiSettings = {
        provider: aiProvider,
        model:
            aiStored.model ??
            PROVIDERS.find((item) => item.value === aiProvider)?.model ??
            "",
        apiKeyLast4: aiStored.apiKeyLast4 ?? null,
    };

    const voiceStored = (voiceRow?.value ?? {}) as Partial<VoiceSettings>;
    const voiceProvider = VOICE_PROVIDERS.find(
        (item) => item.value === voiceStored.provider,
    );
    const voice: VoiceSettings = {
        provider: voiceProvider?.value ?? VOICE_PROVIDERS[0].value,
        model:
            voiceStored.model ??
            voiceProvider?.model ??
            VOICE_PROVIDERS[0].model,
        apiKeyLast4: voiceStored.apiKeyLast4 ?? null,
    };

    const timezones = TIMEZONES.includes(defaults.timezone)
        ? TIMEZONES
        : [defaults.timezone, ...TIMEZONES];

    return (
        <div className="flex flex-col gap-5">
            <PageHeader
                title="Master settings"
                description="Platform branding and defaults, plus the providers used for question extraction and voice dictation."
            />

            <div className="grid gap-4 xl:grid-cols-2">
                <Card className="gap-4 p-5 xl:col-span-2">
                    <div className="flex items-start gap-3">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand">
                            <Palette className="size-5" />
                        </div>
                        <div>
                            <h2 className="text-lg font-medium">
                                Platform defaults
                            </h2>
                            <p className="text-sm text-muted-foreground">
                                Used for new institutions and the master
                                dashboard itself. Institutions can still
                                override the brand colour from their own
                                settings.
                            </p>
                        </div>
                    </div>

                    <SettingsForm
                        action={savePlatformSettings}
                        submitLabel="Save defaults"
                    >
                        <FormGrid>
                            <Field label="Platform name" htmlFor="platformName">
                                <Input
                                    id="platformName"
                                    name="platformName"
                                    defaultValue={defaults.platformName}
                                    required
                                />
                            </Field>
                            <Field
                                label="Support email"
                                htmlFor="supportEmail"
                                hint="Shown to institutions on billing and account screens."
                            >
                                <Input
                                    id="supportEmail"
                                    name="supportEmail"
                                    type="email"
                                    placeholder="support@questionpaper.app"
                                    defaultValue={defaults.supportEmail}
                                />
                            </Field>

                            <Field
                                label="Brand colour"
                                htmlFor="defaultBrandColor"
                                hint={`Current default: ${defaults.defaultBrandColor}`}
                            >
                                <div className="flex items-center gap-3">
                                    <input
                                        id="defaultBrandColor"
                                        name="defaultBrandColor"
                                        type="color"
                                        defaultValue={
                                            defaults.defaultBrandColor
                                        }
                                        className="h-11 w-20 cursor-pointer rounded-full border border-border bg-surface p-1"
                                    />
                                    <span className="font-mono text-xs text-muted-foreground">
                                        {defaults.defaultBrandColor}
                                    </span>
                                </div>
                            </Field>
                            <Field label="Timezone" htmlFor="timezone">
                                <Select
                                    name="timezone"
                                    defaultValue={defaults.timezone}
                                >
                                    <SelectTrigger id="timezone">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {timezones.map((zone) => (
                                            <SelectItem key={zone} value={zone}>
                                                {zone}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </Field>

                            <Field label="Default language" htmlFor="locale">
                                <Select
                                    name="locale"
                                    defaultValue={defaults.locale}
                                >
                                    <SelectTrigger id="locale">
                                        <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {LOCALES.map((item) => (
                                            <SelectItem
                                                key={item.value}
                                                value={item.value}
                                            >
                                                {item.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </Field>
                            <Field
                                label="Trial days"
                                htmlFor="defaultTrialDays"
                                hint="Trial length proposed when onboarding a new institution."
                            >
                                <Input
                                    id="defaultTrialDays"
                                    name="defaultTrialDays"
                                    type="number"
                                    min={0}
                                    max={365}
                                    defaultValue={defaults.defaultTrialDays}
                                />
                            </Field>

                            <Field
                                label="Default plan"
                                htmlFor="defaultPlanId"
                                hint="Pre-selected when starting a subscription."
                                className="sm:col-span-2"
                            >
                                <select
                                    id="defaultPlanId"
                                    name="defaultPlanId"
                                    defaultValue={defaults.defaultPlanId}
                                    className="h-11 w-full rounded-full border border-border bg-surface px-5 text-sm text-foreground"
                                >
                                    <option value="">No default plan</option>
                                    {plans.map((plan) => (
                                        <option key={plan.id} value={plan.id}>
                                            {plan.name} — {bdt(plan.priceBdt)} /{" "}
                                            {plan.durationDays} days
                                        </option>
                                    ))}
                                </select>
                            </Field>
                        </FormGrid>
                    </SettingsForm>
                </Card>

                <Card className="gap-4 p-5">
                    <div className="flex items-start gap-3">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand">
                            <Bot className="size-5" />
                        </div>
                        <div>
                            <h2 className="text-lg font-medium">AI provider</h2>
                            <p className="text-sm text-muted-foreground">
                                Powers image and PDF question extraction. The
                                key is encrypted before it is stored.
                            </p>
                        </div>
                    </div>

                    {ai.apiKeyLast4 ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface px-4 py-3">
                            <div className="flex items-center gap-2 text-sm">
                                <Plug className="size-4 text-muted-foreground" />
                                <span>Key ending</span>
                                <span className="font-mono">
                                    ••••{ai.apiKeyLast4}
                                </span>
                            </div>
                            <Badge variant="success">Connected</Badge>
                        </div>
                    ) : (
                        <div className="rounded-2xl bg-surface px-4 py-3 text-sm text-muted-foreground">
                            No API key stored yet. Extraction stays off until
                            one is saved.
                        </div>
                    )}

                    <SettingsForm
                        action={saveAiSettings}
                        submitLabel="Save AI settings"
                    >
                        <div className="flex flex-col gap-4">
                            <AiProviderFields
                                providers={PROVIDERS}
                                provider={ai.provider}
                                model={ai.model}
                            />
                            <Field
                                label="API key"
                                htmlFor="apiKey"
                                hint={
                                    ai.apiKeyLast4
                                        ? `Leave blank to keep the key ending ${ai.apiKeyLast4}.`
                                        : "Paste the provider API key. It is shown only as its last four characters."
                                }
                            >
                                <Input
                                    id="apiKey"
                                    name="apiKey"
                                    type="password"
                                    autoComplete="off"
                                    placeholder={
                                        ai.apiKeyLast4 ? "••••••••••••" : "sk-…"
                                    }
                                />
                            </Field>
                        </div>
                    </SettingsForm>

                    {ai.apiKeyLast4 ? (
                        <div className="flex justify-end border-t border-border/60 pt-3">
                            <ActionForm
                                action={clearAiKey}
                                variant="ghost"
                                confirm="Remove the stored API key? Question extraction stops until a new key is saved."
                            >
                                <Trash2 />
                                Remove key
                            </ActionForm>
                        </div>
                    ) : null}
                </Card>

                <Card className="gap-4 p-5">
                    <div className="flex items-start gap-3">
                        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand">
                            <Mic className="size-5" />
                        </div>
                        <div>
                            <h2 className="text-lg font-medium">
                                Voice transcription
                            </h2>
                            <p className="text-sm text-muted-foreground">
                                Converts dictated Bangla or English into
                                question text in the composer. The key is
                                encrypted before it is stored.
                            </p>
                        </div>
                    </div>

                    {voice.apiKeyLast4 ? (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface px-4 py-3">
                            <div className="flex items-center gap-2 text-sm">
                                <Plug className="size-4 text-muted-foreground" />
                                <span>Key ending</span>
                                <span className="font-mono">
                                    ••••{voice.apiKeyLast4}
                                </span>
                            </div>
                            <Badge variant="success">Connected</Badge>
                        </div>
                    ) : (
                        <div className="rounded-2xl bg-surface px-4 py-3 text-sm text-muted-foreground">
                            No voice key stored yet. The microphone stays hidden
                            in the composer until one is saved.
                        </div>
                    )}

                    <SettingsForm
                        action={saveVoiceSettings}
                        submitLabel="Save voice settings"
                    >
                        <div className="flex flex-col gap-4">
                            <VoiceProviderFields
                                providers={VOICE_PROVIDERS}
                                provider={voice.provider}
                                model={voice.model}
                            />
                            <Field
                                label="API key"
                                htmlFor="voiceApiKey"
                                hint={
                                    voice.apiKeyLast4
                                        ? `Leave blank to keep the key ending ${voice.apiKeyLast4}.`
                                        : "Paste the speech provider's API key. It is shown only as its last four characters."
                                }
                            >
                                <Input
                                    id="voiceApiKey"
                                    name="apiKey"
                                    type="password"
                                    autoComplete="off"
                                    placeholder={
                                        voice.apiKeyLast4
                                            ? "••••••••••••"
                                            : "sk-… or AIza…"
                                    }
                                />
                            </Field>
                        </div>
                    </SettingsForm>

                    {voice.apiKeyLast4 ? (
                        <div className="flex justify-end border-t border-border/60 pt-3">
                            <ActionForm
                                action={clearVoiceKey}
                                variant="ghost"
                                confirm="Remove the stored voice key? Voice dictation stops until a new key is saved."
                            >
                                <Trash2 />
                                Remove key
                            </ActionForm>
                        </div>
                    ) : null}
                </Card>
            </div>

            <Card className="p-4 text-sm text-muted-foreground">
                Payments are approved manually for now. When PipraPay is
                connected, its credentials will live here alongside the AI
                provider.
            </Card>
        </div>
    );
}
