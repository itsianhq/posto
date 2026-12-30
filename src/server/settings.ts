import { eq } from "drizzle-orm"
import { env } from "cloudflare:workers"
import { getDb, schema, type Db } from "@/server/db/client"

export type SettingKey =
  | "auth_secret"
  | "team_name"
  | "setup_completed_at"
  | "account_id"
  | "worker_name"
  | "push_vapid"

export async function getSetting(
  key: SettingKey,
  db: Db = getDb(),
): Promise<string | null> {
  const row = await db.query.settings.findFirst({
    where: eq(schema.settings.key, key),
  })
  return row?.value ?? null
}

export async function setSetting(
  key: SettingKey,
  value: string,
  db: Db = getDb(),
): Promise<void> {
  await db
    .insert(schema.settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: schema.settings.key, set: { value } })
}

/** Secrets are optional at deploy time; read them without widening `Env`. */
export function optionalSecret(name: string): string | undefined {
  const value = (env as unknown as Record<string, unknown>)[name]
  return typeof value === "string" && value.length > 0 ? value : undefined
}
