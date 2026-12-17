import { z } from "zod";

const serverSchema = z.object({
  DATABASE_URL: z.string().url("DATABASE_URL must be a valid postgres URL"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  NEXT_PUBLIC_SITE_URL: z.string().url().optional(),
  SUPABASE_URL: z.string().url().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1).optional(),
  // E-mail (Part 10). All optional: without them the site works and e-mail simply stays off.
  // Cross-field checks live in src/server/notifications/config.ts so a half-filled setup never stops the site.
  EMAIL_PROVIDER: z.string().optional(),
  SMTP_HOST: z.string().optional(), SMTP_PORT: z.string().optional(), SMTP_SECURE: z.string().optional(), SMTP_REQUIRE_TLS: z.string().optional(),
  SMTP_USER: z.string().optional(), SMTP_PASSWORD: z.string().optional(),
  EMAIL_FROM_ADDRESS: z.string().optional(), EMAIL_FROM_NAME: z.string().optional(),
  CRON_SECRET: z.string().optional(),
});

export type ServerEnv = z.infer<typeof serverSchema>;

let cached: ServerEnv | undefined;

/** Validated server-side environment. Throws a readable error listing every problem. Never import in client code. */
export function getServerEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = serverSchema.safeParse(process.env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${problems}`);
  }
  cached = parsed.data;
  return cached;
}
