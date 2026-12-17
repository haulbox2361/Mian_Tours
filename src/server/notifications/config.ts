import "server-only";

/**
 * E-mail delivery settings come from environment variables only (never the database, never the browser), because
 * they contain credentials. What the business wants (switch on/off, who gets alerts) is in Company Settings.
 * Reads process.env on every call so a changed variable is noticed after a restart and tests can change it.
 */
export type EmailConfig =
  | { configured: true; host: string; port: number; secure: boolean; requireTls: boolean; user: string | null; password: string | null; fromAddress: string; fromName: string | null }
  | { configured: false; missing: string[]; reason: string };

const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

export function getEmailConfig(env: Record<string, string | undefined> = process.env): EmailConfig {
  const provider = (env.EMAIL_PROVIDER ?? "none").trim().toLowerCase();
  if (provider === "none" || provider === "") return { configured: false, missing: [], reason: "EMAIL_PROVIDER is not set, so no e-mail is sent." };
  if (provider !== "smtp") return { configured: false, missing: ["EMAIL_PROVIDER"], reason: `EMAIL_PROVIDER "${provider}" is not supported. Use "smtp" or "none".` };

  const missing: string[] = [];
  const host = env.SMTP_HOST?.trim();
  const fromAddress = env.EMAIL_FROM_ADDRESS?.trim();
  if (!host) missing.push("SMTP_HOST");
  if (!fromAddress) missing.push("EMAIL_FROM_ADDRESS");
  const user = env.SMTP_USER?.trim() || null;
  const password = env.SMTP_PASSWORD || null;
  if (Boolean(user) !== Boolean(password)) missing.push(user ? "SMTP_PASSWORD" : "SMTP_USER");
  const port = env.SMTP_PORT ? Number(env.SMTP_PORT) : 587;
  if (!Number.isInteger(port) || port < 1 || port > 65535) missing.push("SMTP_PORT");
  if (fromAddress && !EMAIL.test(fromAddress)) missing.push("EMAIL_FROM_ADDRESS");
  if (missing.length) return { configured: false, missing: [...new Set(missing)], reason: `Missing or invalid: ${[...new Set(missing)].join(", ")}.` };

  const secure = env.SMTP_SECURE ? ["1", "true", "yes"].includes(env.SMTP_SECURE.trim().toLowerCase()) : port === 465;
  const requireTls = env.SMTP_REQUIRE_TLS ? ["1", "true", "yes"].includes(env.SMTP_REQUIRE_TLS.trim().toLowerCase()) : !secure && port === 587;
  const fromName = env.EMAIL_FROM_NAME?.trim().replace(/[\r\n"<>]/g, "") || null;
  return { configured: true, host: host!, port, secure, requireTls, user, password, fromAddress: fromAddress!, fromName };
}

/** A shared secret for the scheduled processing route. Must be long enough to be unguessable. */
export function getCronSecret(env: Record<string, string | undefined> = process.env): string | null {
  const s = env.CRON_SECRET?.trim();
  return s && s.length >= 24 ? s : null;
}
