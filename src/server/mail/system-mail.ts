import { env } from "cloudflare:workers"
import { asc, eq } from "drizzle-orm"
import { getDb, schema } from "@/server/db/client"
import { getSetting } from "@/server/settings"

/** Sends Posto's own notices (invites) from no-reply@ on a domain with sending set up. */
export async function sendSystemEmail(args: { to: string; subject: string; text: string; html: string }) {
  const domain = await getDb().query.domains.findFirst({
    where: eq(schema.domains.routingStatus, "ready"),
    orderBy: asc(schema.domains.createdAt),
  })
  if (!domain) throw new Error("No email domain is set up yet.")
  const teamName = (await getSetting("team_name")) ?? "Posto"
  await env.EMAIL.send({
    from: { email: `no-reply@${domain.name}`, name: teamName },
    to: args.to,
    subject: args.subject,
    text: args.text,
    html: args.html,
  })
}
