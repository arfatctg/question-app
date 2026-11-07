import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  MAIL_FROM: z.string().default("Question Paper <no-reply@questionpaper.local>"),
  // Mail is logged instead of sent when SMTP_HOST is absent.
  SMTP_HOST: z.string().min(1).optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z
    .string()
    .optional()
    .transform((value) => value === "true" || value === "1"),
  SMTP_USER: z.string().min(1).optional(),
  SMTP_PASS: z.string().min(1).optional(),
  CRON_SECRET: z.string().min(16).optional(),
  // Online payments stay disabled until every PipraPay key is present.
  PIPRAPAY_BASE_URL: z.string().url().optional(),
  PIPRAPAY_API_KEY: z.string().min(8).optional(),
  PIPRAPAY_SECRET_KEY: z.string().min(8).optional(),
  PIPRAPAY_WEBHOOK_SECRET: z.string().min(16).optional(),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
});

export type Env = z.infer<typeof envSchema>;

let cached: Env | null = null;

export function env(): Env {
  if (cached) return cached;

  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(`Invalid environment variables:\n${issues}`);
  }

  cached = parsed.data;
  return cached;
}
