import { eq } from "drizzle-orm"
import { CloudflareApiError, type CloudflareApi } from "@/server/cloudflare-api"
import { getDb, schema } from "@/server/db/client"

export type StepResult = {
  step: "mx" | "routing" | "catch_all" | "sending" | "events"
  ok: boolean
  warning?: boolean
  detail: string
}

const CLOUDFLARE_MX = /\.mx\.cloudflare\.net\.?$/i

function describe(err: unknown): string {
  if (err instanceof CloudflareApiError) {
    if (err.status === 403 || err.errors.some((e) => e.code === 10000 || e.code === 9109))
      return `Missing permission: ${err.message}`
    return err.message
  }
  return err instanceof Error ? err.message : String(err)
}

/**
 * One-click domain setup: Email Routing on, catch-all to this Worker, sending
 * onboarded, delivery events subscribed. Each step is idempotent.
 */
export async function setupDomain(
  api: CloudflareApi,
  opts: {
    accountId: string
    workerName: string
    zone: { id: string; name: string }
    allowExistingMx?: boolean
  },
): Promise<{ ok: boolean; steps: StepResult[]; domainId: string }> {
  const { accountId, workerName, zone } = opts
  const steps: StepResult[] = []
  const fail = () => ({ ok: false, steps, domainId: "" })

  try {
    const mx = await api.listMxRecords(zone.id, zone.name)
    const foreign = mx.filter((r) => !CLOUDFLARE_MX.test(r.content))
    if (foreign.length > 0 && !opts.allowExistingMx) {
      steps.push({
        step: "mx",
        ok: false,
        detail: `${zone.name} already receives mail via ${foreign.map((r) => r.content).join(", ")}. Setting up Posto would replace it.`,
      })
      return fail()
    }
    steps.push({ step: "mx", ok: true, detail: "No conflicting mail servers" })
  } catch (err) {
    steps.push({
      step: "mx",
      ok: true,
      warning: true,
      detail: `Could not check existing MX records (${describe(err)})`,
    })
  }

  try {
    const routing = await api.getEmailRouting(zone.id).catch(() => null)
    if (!routing?.enabled) await api.enableEmailRouting(zone.id)
    steps.push({ step: "routing", ok: true, detail: "Email Routing enabled" })
  } catch (err) {
    steps.push({ step: "routing", ok: false, detail: describe(err) })
    return fail()
  }

  try {
    await api.setCatchAllToWorker(zone.id, workerName)
    steps.push({
      step: "catch_all",
      ok: true,
      detail: `All mail for *@${zone.name} goes to Posto`,
    })
  } catch (err) {
    steps.push({ step: "catch_all", ok: false, detail: describe(err) })
    return fail()
  }

  try {
    const existing = await api.listSendingDomains(zone.id)
    const sending =
      existing.find((s) => s.name === zone.name) ??
      (await api.createSendingDomain(zone.id, zone.name))
    await api.createSendingDns(zone.id, sending.id)
    steps.push({ step: "sending", ok: true, detail: "Sending enabled with SPF, DKIM and DMARC" })
  } catch (err) {
    steps.push({ step: "sending", ok: false, detail: describe(err) })
    return fail()
  }

  try {
    const queues = await api.listQueues(accountId)
    const queue =
      queues.find(
        (q) =>
          q.queue_name.endsWith("-email-events") &&
          q.consumers?.some((c) => (c.script ?? c.service) === workerName),
      ) ?? queues.find((q) => q.queue_name.endsWith("-email-events"))
    if (!queue) throw new Error("Delivery events queue not found")
    const subs = await api.listEventSubscriptions(accountId, queue.queue_id)
    if (!subs.some((s) => s.source?.domain === zone.name)) {
      await api.createSendingEventSubscription(accountId, {
        queueId: queue.queue_id,
        zoneId: zone.id,
        domain: zone.name,
      })
    }
    steps.push({ step: "events", ok: true, detail: "Delivery status tracking on" })
  } catch (err) {
    steps.push({
      step: "events",
      ok: true,
      warning: true,
      detail: `Delivery status tracking is off (${describe(err)})`,
    })
  }

  const db = getDb()
  const [row] = await db
    .insert(schema.domains)
    .values({
      name: zone.name,
      zoneId: zone.id,
      routingStatus: "ready",
      sendingStatus: "pending",
    })
    .onConflictDoUpdate({
      target: schema.domains.name,
      set: { zoneId: zone.id, routingStatus: "ready", lastError: null },
    })
    .returning()

  return { ok: true, steps, domainId: row!.id }
}

export async function refreshDomainStatus(api: CloudflareApi, domainId: string) {
  const db = getDb()
  const domain = await db.query.domains.findFirst({
    where: eq(schema.domains.id, domainId),
  })
  if (!domain) throw new Error("Domain not found")

  const routing = await api.getEmailRouting(domain.zoneId).catch(() => null)
  const sending = (await api.listSendingDomains(domain.zoneId)).find(
    (s) => s.name === domain.name,
  )
  const dns = sending
    ? await api.getSendingDnsStatus(domain.zoneId, sending.id).catch(() => null)
    : null

  const routingStatus = routing?.enabled ? "ready" : "pending"
  const sendingStatus = dns?.status === "ready" ? "ready" : "pending"
  await db
    .update(schema.domains)
    .set({ routingStatus, sendingStatus })
    .where(eq(schema.domains.id, domainId))
  return { routingStatus, sendingStatus }
}
