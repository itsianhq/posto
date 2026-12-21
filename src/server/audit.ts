import { getDb, schema } from "@/server/db/client"

export async function audit(userId: string | null, action: string, target: string | null, meta: Record<string, unknown> = {}) {
  await getDb()
    .insert(schema.auditLog)
    .values({ userId, action, target, metaJson: JSON.stringify(meta) })
}
