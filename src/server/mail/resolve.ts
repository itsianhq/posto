import { and, eq } from "drizzle-orm"
import { getDb, schema, type Db } from "@/server/db/client"
import { routingLocalPart, splitAddress } from "@/server/mail/address"

export type Recipient = { mailboxId: string; domainId: string; via: "mailbox" | "alias" | "catch_all" }

export async function resolveRecipient(
  address: string,
  db: Db = getDb(),
): Promise<Recipient | null> {
  const parts = splitAddress(address)
  if (!parts) return null
  const domain = await db.query.domains.findFirst({
    where: eq(schema.domains.name, parts.domain),
  })
  if (!domain) return null
  const local = routingLocalPart(parts.local)

  const mailbox = await db.query.mailboxes.findFirst({
    where: and(eq(schema.mailboxes.domainId, domain.id), eq(schema.mailboxes.localPart, local)),
  })
  if (mailbox) return { mailboxId: mailbox.id, domainId: domain.id, via: "mailbox" }

  const alias = await db.query.aliases.findFirst({
    where: and(eq(schema.aliases.domainId, domain.id), eq(schema.aliases.localPart, local)),
  })
  if (alias) return { mailboxId: alias.mailboxId, domainId: domain.id, via: "alias" }

  if (domain.catchAllMailboxId) {
    return { mailboxId: domain.catchAllMailboxId, domainId: domain.id, via: "catch_all" }
  }
  return null
}
