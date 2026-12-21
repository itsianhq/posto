import { createServerFn } from "@tanstack/react-start"
import {
  deleteCookie,
  getCookie,
  getRequest,
  setCookie,
} from "@tanstack/react-start/server"
import { and, count, eq } from "drizzle-orm"
import { z } from "zod"
import { env } from "cloudflare:workers"
import { getAuth, getSession } from "@/server/auth"
import { createCloudflareApi, CloudflareApiError } from "@/server/cloudflare-api"
import { randomToken, sign, verifySigned } from "@/server/crypto"
import { getDb, schema } from "@/server/db/client"
import { getSetting, setSetting } from "@/server/settings"
import { resolveOwnership } from "@/server/setup/ownership"
import { refreshDomainStatus, setupDomain } from "@/server/setup/domain"

const CLAIM_COOKIE = "posto_setup"
const CLAIM_TTL_MS = 60 * 60 * 1000

async function ensureAuthSecret(): Promise<string> {
  const existing = await getSetting("auth_secret")
  if (existing) return existing
  await getDb()
    .insert(schema.settings)
    .values({ key: "auth_secret", value: randomToken(32) })
    .onConflictDoNothing()
  return (await getSetting("auth_secret"))!
}

async function adminCount() {
  const [row] = await getDb()
    .select({ n: count() })
    .from(schema.user)
    .where(eq(schema.user.role, "admin"))
  return row?.n ?? 0
}

async function hasValidClaim(): Promise<boolean> {
  const cookie = getCookie(CLAIM_COOKIE)
  const secret = await getSetting("auth_secret")
  if (!cookie || !secret) return false
  const payload = await verifySigned(secret, cookie)
  if (!payload) return false
  const exp = Number(payload.split(":")[2])
  return Number.isFinite(exp) && exp > Date.now()
}

async function requireAdmin() {
  const session = await getSession(getRequest().headers)
  if (!session || session.user.role !== "admin") {
    throw new Error("Admin access required")
  }
  return session
}

async function setupContext() {
  const [accountId, workerName] = await Promise.all([
    getSetting("account_id"),
    getSetting("worker_name"),
  ])
  if (!accountId || !workerName) throw new Error("Instance is not claimed yet")
  return { accountId, workerName }
}

function friendly(err: unknown): string {
  if (err instanceof CloudflareApiError) return err.message
  return err instanceof Error ? err.message : String(err)
}

export const getBootState = createServerFn({ method: "GET" }).handler(
  async () => {
    const [completedAt, teamName, admins, session, claimed] = await Promise.all([
      getSetting("setup_completed_at"),
      getSetting("team_name"),
      adminCount(),
      getSession(getRequest().headers),
      hasValidClaim(),
    ])
    return {
      setupCompleted: Boolean(completedAt),
      hasAdmin: admins > 0,
      claimed,
      teamName,
      user: session
        ? {
            id: session.user.id,
            name: session.user.name,
            email: session.user.email,
            role: session.user.role ?? "member",
          }
        : null,
    }
  },
)

export const claimInstance = createServerFn({ method: "POST" })
  .validator(z.object({ token: z.string().min(20) }))
  .handler(async ({ data }) => {
    if ((await adminCount()) > 0) {
      throw new Error("This Posto instance is already claimed. Sign in instead.")
    }
    const api = createCloudflareApi(data.token)
    try {
      await api.verifyToken()
    } catch {
      throw new Error("That token is not valid or has expired.")
    }

    const host = new URL(getRequest().url).host
    const owner = await resolveOwnership(api, host).catch((err) => {
      throw new Error(`Could not check ownership: ${friendly(err)}`)
    })
    if (!owner) {
      throw new Error(
        "This token can't see the Cloudflare account running this Posto deployment. Use a token from the account you deployed to, with Workers Scripts Read.",
      )
    }

    const secret = await ensureAuthSecret()
    await setSetting("account_id", owner.accountId)
    await setSetting("worker_name", owner.workerName)

    const exp = Date.now() + CLAIM_TTL_MS
    setCookie(CLAIM_COOKIE, await sign(secret, `claim:${owner.accountId}:${exp}`), {
      httpOnly: true,
      secure: new URL(getRequest().url).protocol === "https:",
      sameSite: "lax",
      path: "/",
      maxAge: CLAIM_TTL_MS / 1000,
    })
    return { accountName: owner.accountName, workerName: owner.workerName }
  })

export const createAdmin = createServerFn({ method: "POST" })
  .validator(
    z.object({
      teamName: z.string().trim().min(1).max(80),
      name: z.string().trim().min(1).max(80),
      email: z.email().transform((e) => e.toLowerCase()),
      password: z.string().min(10).max(128),
    }),
  )
  .handler(async ({ data }) => {
    if ((await adminCount()) > 0) throw new Error("An admin already exists.")
    if (!(await hasValidClaim())) {
      throw new Error("Setup session expired. Paste your Cloudflare token again.")
    }

    const auth = await getAuth()
    const ctx = await auth.$context
    const hash = await ctx.password.hash(data.password)
    const user = await ctx.internalAdapter.createUser(
      {
        email: data.email,
        name: data.name,
        emailVerified: true,
        role: "admin",
      },
      { method: "admin" },
    )
    await ctx.internalAdapter.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: hash,
    })
    await setSetting("team_name", data.teamName)

    await auth.api.signInEmail({
      body: { email: data.email, password: data.password },
      headers: getRequest().headers,
    })
    deleteCookie(CLAIM_COOKIE, { path: "/" })
    return { userId: user.id }
  })

export const listSetupZones = createServerFn({ method: "POST" })
  .validator(z.object({ token: z.string().min(20) }))
  .handler(async ({ data }) => {
    await requireAdmin()
    const { accountId } = await setupContext()
    const api = createCloudflareApi(data.token)
    const zones = await api.listZones(accountId).catch((err) => {
      throw new Error(`Could not list domains: ${friendly(err)}`)
    })
    const known = await getDb().query.domains.findMany()
    return zones.map((z) => {
      const domain = known.find((d) => d.name === z.name)
      return {
        id: z.id,
        name: z.name,
        status: z.status,
        domainId: domain?.id ?? null,
        routingStatus: domain?.routingStatus ?? null,
        sendingStatus: domain?.sendingStatus ?? null,
      }
    })
  })

export const setupDomainFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      token: z.string().min(20),
      zoneId: z.string().min(1),
      zoneName: z.string().min(1),
      allowExistingMx: z.boolean().default(false),
    }),
  )
  .handler(async ({ data }) => {
    await requireAdmin()
    const { accountId, workerName } = await setupContext()
    const api = createCloudflareApi(data.token)
    return setupDomain(api, {
      accountId,
      workerName,
      zone: { id: data.zoneId, name: data.zoneName },
      allowExistingMx: data.allowExistingMx,
    })
  })

export const refreshDomainFn = createServerFn({ method: "POST" })
  .validator(z.object({ token: z.string().min(20), domainId: z.string() }))
  .handler(async ({ data }) => {
    await requireAdmin()
    return refreshDomainStatus(createCloudflareApi(data.token), data.domainId)
  })

export const listDomainsAndMailboxes = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireAdmin()
    const db = getDb()
    const [domains, mailboxes] = await Promise.all([
      db.query.domains.findMany(),
      db.query.mailboxes.findMany(),
    ])
    return {
      domains: domains.map((d) => ({
        id: d.id,
        name: d.name,
        routingStatus: d.routingStatus,
        sendingStatus: d.sendingStatus,
      })),
      mailboxes: mailboxes.map((m) => {
        const domain = domains.find((d) => d.id === m.domainId)
        return {
          id: m.id,
          address: `${m.localPart}@${domain?.name ?? "?"}`,
          displayName: m.displayName,
          type: m.type,
        }
      }),
    }
  },
)

export const createMailboxFn = createServerFn({ method: "POST" })
  .validator(
    z.object({
      domainId: z.string(),
      localPart: z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/, "Use letters, numbers, dots, dashes or underscores"),
      displayName: z.string().trim().min(1).max(80),
      type: z.enum(["personal", "shared"]),
    }),
  )
  .handler(async ({ data }) => {
    const session = await requireAdmin()
    const db = getDb()
    const clash = await db.query.mailboxes.findFirst({
      where: and(
        eq(schema.mailboxes.domainId, data.domainId),
        eq(schema.mailboxes.localPart, data.localPart),
      ),
    })
    if (clash) throw new Error("That address already exists.")

    const [mailbox] = await db
      .insert(schema.mailboxes)
      .values({
        domainId: data.domainId,
        localPart: data.localPart,
        displayName: data.displayName,
        type: data.type,
      })
      .returning()
    await db.insert(schema.mailboxMembers).values({
      mailboxId: mailbox!.id,
      userId: session.user.id,
      role: "owner",
      canSend: true,
    })
    return { id: mailbox!.id }
  })

export const sendTestEmail = createServerFn({ method: "POST" })
  .validator(z.object({ mailboxId: z.string(), to: z.email() }))
  .handler(async ({ data }) => {
    const session = await requireAdmin()
    const db = getDb()
    const mailbox = await db.query.mailboxes.findFirst({
      where: eq(schema.mailboxes.id, data.mailboxId),
    })
    if (!mailbox) throw new Error("Mailbox not found")
    const domain = await db.query.domains.findFirst({
      where: eq(schema.domains.id, mailbox.domainId),
    })
    const from = `${mailbox.localPart}@${domain!.name}`
    const teamName = (await getSetting("team_name")) ?? "Posto"
    try {
      const result = await env.EMAIL.send({
        from: { email: from, name: mailbox.displayName },
        to: data.to,
        subject: `Posto is ready for ${teamName}`,
        text: `Hi! ${session.user.name} just set up Posto for ${teamName}. This test message was sent from ${from}. Reply to check that receiving works too.`,
        html: `<p>Hi!</p><p>${escapeHtml(session.user.name)} just set up <b>Posto</b> for ${escapeHtml(teamName)}. This test message was sent from <b>${from}</b>.</p><p>Reply to check that receiving works too.</p>`,
      })
      return { ok: true as const, messageId: result.messageId }
    } catch (err) {
      const code = (err as { code?: string }).code
      if (code === "E_RECIPIENT_NOT_ALLOWED" || code === "E_SENDER_NOT_VERIFIED") {
        return {
          ok: false as const,
          retry: true,
          message: "Cloudflare is still activating sending for this domain. This usually takes about a minute.",
        }
      }
      if (code === "E_RECIPIENT_PLAN_RESTRICTED") {
        return {
          ok: false as const,
          retry: false,
          message: "Your Cloudflare account is on Workers Free, which can only send to verified addresses. Upgrade to Workers Paid to send to anyone.",
        }
      }
      return { ok: false as const, retry: false, message: friendly(err) }
    }
  })

export const completeSetup = createServerFn({ method: "POST" }).handler(
  async () => {
    await requireAdmin()
    const db = getDb()
    const [mailboxes] = await db.select({ n: count() }).from(schema.mailboxes)
    if (!mailboxes?.n) throw new Error("Create at least one mailbox first.")
    await setSetting("setup_completed_at", new Date().toISOString())
    return { ok: true }
  },
)

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
}
