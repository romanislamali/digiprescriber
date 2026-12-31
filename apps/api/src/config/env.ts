import { z } from 'zod';

const postgresUrl = z.url({ protocol: /^postgres(ql)?$/ });

const isLoopback = (hostname: string) => ['127.0.0.1', 'localhost'].includes(hostname);

/** Exactly scheme, host and port, because it is compared with the Origin header as text. */
const webOrigin = z.string().refine((value) => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.origin === value && (url.protocol === 'https:' || isLoopback(url.hostname));
});

const smtpUrl = z.url({ protocol: /^smtps?$/ }).refine((value) => {
  const url = new URL(value);
  return url.protocol === 'smtps:' || isLoopback(url.hostname) || url.hostname === 'mailpit';
});

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  API_HOST: z.string().min(1).default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  /** The one address the web app is served from. */
  WEB_ORIGIN: webOrigin,
  /** Proxies whose X-Forwarded-For is believed, in Express "trust proxy" form. None by default. */
  TRUST_PROXY: z.string().min(1).optional(),
  /** Keys the hashes of email and IP addresses, so they cannot be guessed from a database leak. */
  IDENTIFIER_HASH_KEY: z.string().min(32),
  /** Encrypted, unless it is the local test inbox. */
  SMTP_URL: smtpUrl,
  EMAIL_FROM: z.string().min(3),
  DATABASE_APP_URL: postgresUrl,
  DATABASE_AUTH_URL: postgresUrl,
});

export type Env = z.infer<typeof envSchema>;

/** Fails startup on bad configuration. Reports variable names only, never their values. */
export function validateEnv(raw: Record<string, unknown>): Env {
  const result = envSchema.safeParse(raw);
  if (result.success) return result.data;

  const names = [...new Set(result.error.issues.map((issue) => issue.path.join('.')))];
  throw new Error(`Invalid or missing environment variables: ${names.join(', ')}`);
}
