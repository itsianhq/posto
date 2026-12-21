import { createServerFn } from "@tanstack/react-start"
import { getRequest } from "@tanstack/react-start/server"
import { and, count, desc, eq, gt, inArray, isNull, lt, ne, sql } from "drizzle-orm"
import { z } from "zod"
import { getAuth } from "@/server/auth"
import { audit } from "@/server/audit"
import { randomToken, sha256Hex } from "@/server/crypto"
import { getDb, schema } from "@/server/db/client"
import { AccessError, requireAdminUser, requireUser } from "@/server/mail/access"
import { escapeHtml } from "@/server/mail/compose"
import { sendSystemEmail } from "@/server/mail/system-mail"
import { getSetting } from "@/server/settings"

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const LOCAL_PART = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9](?:[a-z0-9._-]{0,62}[a-z0-9])?$/, "Use letters, numbers, dots, dashes or underscores")

type InviteMailbox = { id: string; role: "owner" | "member"; canSend: boolean }

async function addressTaken(domainId: string, localPart: string) {
  const db = getDb()
  const [m, a] = await Promise.all([
    db.query.mailboxes.findFirst({
      where: and(eq(schema.mailboxes.domainId, domainId), eq(schema.mailboxes.localPart, localPart)),
    }),
    db.query.aliases.findFirst({
      where: and(eq(schema.aliases.domainId, domainId), eq(schema.aliases.localPart, localPart)),
    }),
  ])
  return Boolean(m || a)
}

async function mailboxLabel(mailboxId: string) {
  const [row] = await getDb().all<{ address: string }>(sql`
    SELECT m.local_part || '@' || d.name AS address FROM mailboxes m JOIN domains d ON d.id = m.domain_id WHERE m.id = ${mailboxId}`)
  return row?.address ?? mailboxId
}

async function userLabel(userId: string) {
  const u = await getDb().query.user.findFirst({ where: eq(schema.user.id, userId), columns: { email: true } })
  return u?.email ?? userId
}

async function adminCount(excluding?: string) {
  const [row] = await getDb()
    .select({ n: count() })
    .from(schema.user)
    .where(
      and(
        eq(schema.user.role, "admin"),
        sql`coalesce(${schema.user.banned}, 0) = 0`,
        excluding ? ne(schema.user.id, excluding) : undefined,
      ),
    )
  return row?.n ?? 0
}

/* ----------------------------------------------------------------------------- */
/* Users & invites                                                               */
/* ----------------------------------------------------------------------------- */

export const listUsers = createServerFn({ method: "GET" }).handler(async () => {
  const me = await requireAdminUser()
  const db = getDb()
  const users = await db.query.user.findMany({ orderBy: [desc(schema.user.createdAt)] })
  const memberships = await db.all<{ userId: string; mailboxId: string; address: string; role: string; canSend: number }>(sql`
    SELECT mm.user_id AS userId, mm.mailbox_id AS mailboxId, m.local_part || '@' || d.name AS address, mm.role, mm.can_send AS canSend
      FROM mailbox_members mm JOIN mailboxes m ON m.id = mm.mailbox_id JOIN domains d ON d.id = m.domain_id`)
  const invites = await db.query.invites.findMany({
    where: and(isNull(schema.invites.acceptedAt), gt(schema.invites.expiresAt, new Date())),
    orderBy: [desc(schema.invites.createdAt)],
  })
  return {
    meId: me.id,
    users: users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role ?? "member",
      banned: Boolean(u.banned),
      createdAt: u.createdAt.getTime(),
      mailboxes: memberships
        .filter((m) => m.userId === u.id)
        .map((m) => ({ id: m.mailboxId, address: m.address, role: m.role, canSend: Boolean(m.canSend) })),
    })),
    invites: invites.map((i) => ({
      id: i.id,
      email: i.email,
      role: i.role,
      expiresAt: i.expiresAt.getTime(),
      createdAt: i.createdAt.getTime(),
    })),
  }
})

export const createInvite = createServerFn({ method: "POST" })
  .validator(
    z.object({
      email: z.email().transform((e) => e.toLowerCase()),
      name: z.string().trim().max(80).optional(),
      role: z.enum(["admin", "member"]),
      mailboxes: z.array(z.object({ id: z.string(), canSend: z.boolean() })).max(100),
      personal: z
        .object({ domainId: z.string(), localPart: LOCAL_PART, displayName: z.string().trim().min(1).max(80) })
        .optional(),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireAdminUser()
    const db = getDb()
    if (await db.query.user.findFirst({ where: eq(schema.user.email, data.email) })) {
      throw new Error("Someone with that email already has an account.")
    }

    const mailboxes: InviteMailbox[] = data.mailboxes.map((m) => ({ id: m.id, role: "member", canSend: m.canSend }))
    if (data.personal) {
      if (await addressTaken(data.personal.domainId, data.personal.localPart)) {
        throw new Error("That address is already in use.")
      }
      const [mb] = await db
        .insert(schema.mailboxes)
        .values({
          domainId: data.personal.domainId,
          localPart: data.personal.localPart,
          displayName: data.personal.displayName,
          type: "personal",
        })
        .returning()
      mailboxes.unshift({ id: mb!.id, role: "owner", canSend: true })
    }

    const token = randomToken(32)
    const [invite] = await db
      .insert(schema.invites)
      .values({
        email: data.email,
        role: data.role,
        tokenHash: await sha256Hex(token),
        mailboxIdsJson: JSON.stringify(mailboxes),
        invitedBy: me.id,
        expiresAt: new Date(Date.now() + INVITE_TTL_MS),
      })
      .returning()
    await audit(me.id, "invite.create", data.email, { role: data.role, mailboxes: mailboxes.length })

    const link = `${new URL(getRequest().url).origin}/invite/${token}`
    const teamName = (await getSetting("team_name")) ?? "Posto"
    let emailed = false
    let emailError: string | null = null
    try {
      await sendSystemEmail({
        to: data.email,
        subject: `${me.name} invited you to ${teamName} on Posto`,
        text: `${me.name} invited you to join ${teamName}'s email on Posto.\n\nAccept the invite: ${link}\n\nThe link works for 7 days.`,
        html: `<p>${escapeHtml(me.name)} invited you to join <b>${escapeHtml(teamName)}</b>'s email on Posto.</p><p><a href="${link}">Accept the invite</a></p><p style="color:#666">The link works for 7 days.</p>`,
      })
      emailed = true
    } catch (err) {
      emailError = err instanceof Error ? err.message : String(err)
    }
    return { inviteId: invite!.id, link, emailed, emailError }
  })

export const revokeInvite = createServerFn({ method: "POST" })
  .validator(z.object({ inviteId: z.string() }))
  .handler(async ({ data }) => {
    const me = await requireAdminUser()
    const db = getDb()
    const invite = await db.query.invites.findFirst({ where: eq(schema.invites.id, data.inviteId) })
    if (!invite) return { ok: true }
    await db.delete(schema.invites).where(eq(schema.invites.id, invite.id))
    await audit(me.id, "invite.revoke", invite.email)
    return { ok: true }
  })

export const updateUser = createServerFn({ method: "POST" })
  .validator(
    z.object({
      userId: z.string(),
      role: z.enum(["admin", "member"]).optional(),
      banned: z.boolean().optional(),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireAdminUser()
    const db = getDb()
    const target = await db.query.user.findFirst({ where: eq(schema.user.id, data.userId) })
    if (!target) throw new Error("User not found.")
    const losesAdmin = (data.role === "member" || data.banned === true) && target.role === "admin"
    if (losesAdmin && (await adminCount(target.id)) === 0) {
      throw new Error("Posto needs at least one active admin.")
    }
    if (target.id === me.id && data.banned) throw new Error("You can't disable your own account.")

    await db
      .update(schema.user)
      .set({
        ...(data.role ? { role: data.role } : {}),
        ...(data.banned !== undefined ? { banned: data.banned, banReason: data.banned ? "Disabled by an admin" : null } : {}),
      })
      .where(eq(schema.user.id, target.id))
    if (data.banned) await db.delete(schema.session).where(eq(schema.session.userId, target.id))
    await audit(me.id, data.banned !== undefined ? (data.banned ? "user.disable" : "user.enable") : "user.role", target.email, {
      role: data.role,
    })
    return { ok: true }
  })

export const setUserPassword = createServerFn({ method: "POST" })
  .validator(z.object({ userId: z.string(), password: z.string().min(10).max(128) }))
  .handler(async ({ data }) => {
    const me = await requireAdminUser()
    const db = getDb()
    const target = await db.query.user.findFirst({ where: eq(schema.user.id, data.userId) })
    if (!target) throw new Error("User not found.")
    const ctx = await (await getAuth()).$context
    const hash = await ctx.password.hash(data.password)
    const res = await db
      .update(schema.account)
      .set({ password: hash })
      .where(and(eq(schema.account.userId, target.id), eq(schema.account.providerId, "credential")))
    if (res.meta.changes === 0) {
      await ctx.internalAdapter.linkAccount({ userId: target.id, providerId: "credential", accountId: target.id, password: hash })
    }
    if (target.id !== me.id) await db.delete(schema.session).where(eq(schema.session.userId, target.id))
    await audit(me.id, "user.password_reset", target.email)
    return { ok: true }
  })

/* ----------------------------------------------------------------------------- */
/* Invite acceptance (public)                                                    */
/* ----------------------------------------------------------------------------- */

async function findInvite(token: string) {
  const invite = await getDb().query.invites.findFirst({
    where: eq(schema.invites.tokenHash, await sha256Hex(token)),
  })
  if (!invite || invite.acceptedAt) return { invite: null, reason: "This invite has already been used or was revoked." }
  if (invite.expiresAt < new Date()) return { invite: null, reason: "This invite has expired. Ask your admin for a new one." }
  return { invite, reason: null }
}

export const getInvite = createServerFn({ method: "GET" })
  .validator(z.object({ token: z.string().min(10).max(200) }))
  .handler(async ({ data }) => {
    const { invite, reason } = await findInvite(data.token)
    const teamName = (await getSetting("team_name")) ?? "Posto"
    if (!invite) return { ok: false as const, reason, teamName }
    const boxes = JSON.parse(invite.mailboxIdsJson) as InviteMailbox[]
    const rows = boxes.length
      ? await getDb().all<{ address: string }>(sql`
          SELECT m.local_part || '@' || d.name AS address FROM mailboxes m JOIN domains d ON d.id = m.domain_id
           WHERE m.id IN (${sql.join(boxes.map((b) => sql`${b.id}`), sql`, `)})`)
      : []
    return { ok: true as const, email: invite.email, teamName, mailboxes: rows.map((r) => r.address) }
  })

export const acceptInvite = createServerFn({ method: "POST" })
  .validator(
    z.object({
      token: z.string().min(10).max(200),
      name: z.string().trim().min(1).max(80),
      password: z.string().min(10).max(128),
    }),
  )
  .handler(async ({ data }) => {
    const { invite, reason } = await findInvite(data.token)
    if (!invite) throw new Error(reason ?? "Invalid invite.")
    const db = getDb()
    if (await db.query.user.findFirst({ where: eq(schema.user.email, invite.email) })) {
      throw new Error("An account with this email already exists. Sign in instead.")
    }

    const auth = await getAuth()
    const ctx = await auth.$context
    const user = await ctx.internalAdapter.createUser(
      { email: invite.email, name: data.name, emailVerified: true, role: invite.role },
      { method: "admin" },
    )
    await ctx.internalAdapter.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: await ctx.password.hash(data.password),
    })

    const boxes = JSON.parse(invite.mailboxIdsJson) as InviteMailbox[]
    const existing = boxes.length
      ? await db
          .select({ id: schema.mailboxes.id })
          .from(schema.mailboxes)
          .where(inArray(schema.mailboxes.id, boxes.map((b) => b.id)))
      : []
    const ids = new Set(existing.map((e) => e.id))
    const rows = boxes.filter((b) => ids.has(b.id))
    if (rows.length) {
      await db
        .insert(schema.mailboxMembers)
        .values(rows.map((b) => ({ mailboxId: b.id, userId: user.id, role: b.role, canSend: b.canSend })))
        .onConflictDoNothing()
    }
    await db.update(schema.invites).set({ acceptedAt: new Date() }).where(eq(schema.invites.id, invite.id))
    await audit(user.id, "invite.accept", invite.email)

    await auth.api.signInEmail({
      body: { email: invite.email, password: data.password },
      headers: getRequest().headers,
    })
    return { ok: true }
  })

/* ----------------------------------------------------------------------------- */
/* Mailboxes, members, aliases                                                   */
/* ----------------------------------------------------------------------------- */

export const listMailboxesAdmin = createServerFn({ method: "GET" }).handler(async () => {
  await requireAdminUser()
  const db = getDb()
  const [domains, mailboxes, members, aliases, users] = await Promise.all([
    db.query.domains.findMany(),
    db.query.mailboxes.findMany(),
    db.all<{ mailboxId: string; userId: string; name: string; email: string; role: string; canSend: number }>(sql`
      SELECT mm.mailbox_id AS mailboxId, u.id AS userId, u.name, u.email, mm.role, mm.can_send AS canSend
        FROM mailbox_members mm JOIN user u ON u.id = mm.user_id ORDER BY u.name`),
    db.query.aliases.findMany(),
    db.query.user.findMany({ columns: { id: true, name: true, email: true, banned: true } }),
  ])
  return {
    domains: domains.map((d) => ({
      id: d.id,
      name: d.name,
      routingStatus: d.routingStatus,
      sendingStatus: d.sendingStatus,
      catchAllMailboxId: d.catchAllMailboxId,
    })),
    users: users.filter((u) => !u.banned).map((u) => ({ id: u.id, name: u.name, email: u.email })),
    mailboxes: mailboxes
      .map((m) => {
        const domain = domains.find((d) => d.id === m.domainId)
        return {
          id: m.id,
          domainId: m.domainId,
          address: `${m.localPart}@${domain?.name ?? "?"}`,
          displayName: m.displayName,
          type: m.type,
          signatureHtml: m.signatureHtml ?? "",
          members: members
            .filter((x) => x.mailboxId === m.id)
            .map((x) => ({ userId: x.userId, name: x.name, email: x.email, role: x.role, canSend: Boolean(x.canSend) })),
          aliases: aliases
            .filter((a) => a.mailboxId === m.id)
            .map((a) => ({ id: a.id, address: `${a.localPart}@${domain?.name ?? "?"}` })),
          isCatchAll: domain?.catchAllMailboxId === m.id,
        }
      })
      .sort((a, b) => (a.type === b.type ? a.address.localeCompare(b.address) : a.type === "shared" ? 1 : -1)),
  }
})

export const createMailboxAdmin = createServerFn({ method: "POST" })
  .validator(
    z.object({
      domainId: z.string(),
      localPart: LOCAL_PART,
      displayName: z.string().trim().min(1).max(80),
      type: z.enum(["personal", "shared"]),
      memberIds: z.array(z.string()).max(200),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireAdminUser()
    const db = getDb()
    if (await addressTaken(data.domainId, data.localPart)) throw new Error("That address is already in use.")
    const [mb] = await db
      .insert(schema.mailboxes)
      .values({ domainId: data.domainId, localPart: data.localPart, displayName: data.displayName, type: data.type })
      .returning()
    const memberIds = [...new Set(data.memberIds)]
    if (memberIds.length) {
      await db.insert(schema.mailboxMembers).values(
        memberIds.map((userId, i) => ({
          mailboxId: mb!.id,
          userId,
          role: (data.type === "personal" && i === 0 ? "owner" : "member") as "owner" | "member",
          canSend: true,
        })),
      )
    }
    await audit(me.id, "mailbox.create", await mailboxLabel(mb!.id), { type: data.type })
    return { id: mb!.id }
  })

export const updateMailbox = createServerFn({ method: "POST" })
  .validator(
    z.object({
      mailboxId: z.string(),
      displayName: z.string().trim().min(1).max(80).optional(),
      signatureHtml: z.string().max(20_000).optional(),
    }),
  )
  .handler(async ({ data }) => {
    const user = await requireUser()
    const db = getDb()
    if (user.role !== "admin") {
      const member = await db.query.mailboxMembers.findFirst({
        where: and(eq(schema.mailboxMembers.mailboxId, data.mailboxId), eq(schema.mailboxMembers.userId, user.id)),
      })
      if (!member || (data.displayName !== undefined && member.role !== "owner")) {
        throw new AccessError("You can't change this mailbox.")
      }
    }
    await db
      .update(schema.mailboxes)
      .set({
        ...(data.displayName !== undefined ? { displayName: data.displayName } : {}),
        ...(data.signatureHtml !== undefined ? { signatureHtml: data.signatureHtml.trim() || null } : {}),
      })
      .where(eq(schema.mailboxes.id, data.mailboxId))
    await audit(user.id, "mailbox.update", await mailboxLabel(data.mailboxId), {
      displayName: data.displayName,
      signature: data.signatureHtml !== undefined,
    })
    return { ok: true }
  })

export const deleteMailbox = createServerFn({ method: "POST" })
  .validator(z.object({ mailboxId: z.string(), confirmAddress: z.string() }))
  .handler(async ({ data }) => {
    const me = await requireAdminUser()
    const db = getDb()
    const [row] = await db.all<{ address: string }>(sql`
      SELECT m.local_part || '@' || d.name AS address FROM mailboxes m JOIN domains d ON d.id = m.domain_id WHERE m.id = ${data.mailboxId}`)
    if (!row) throw new Error("Mailbox not found.")
    if (row.address !== data.confirmAddress.trim().toLowerCase()) throw new Error("Type the address exactly to confirm.")
    await db
      .update(schema.domains)
      .set({ catchAllMailboxId: null })
      .where(eq(schema.domains.catchAllMailboxId, data.mailboxId))
    await db.run(sql`DELETE FROM messages_fts WHERE mailbox_id = ${data.mailboxId}`)
    await db.delete(schema.mailboxes).where(eq(schema.mailboxes.id, data.mailboxId))
    await audit(me.id, "mailbox.delete", row.address)
    return { ok: true }
  })

export const setMember = createServerFn({ method: "POST" })
  .validator(
    z.object({
      mailboxId: z.string(),
      userId: z.string(),
      role: z.enum(["owner", "member"]),
      canSend: z.boolean(),
    }),
  )
  .handler(async ({ data }) => {
    const me = await requireAdminUser()
    await getDb()
      .insert(schema.mailboxMembers)
      .values(data)
      .onConflictDoUpdate({
        target: [schema.mailboxMembers.mailboxId, schema.mailboxMembers.userId],
        set: { role: data.role, canSend: data.canSend },
      })
    await audit(me.id, "mailbox.member_set", `${await mailboxLabel(data.mailboxId)} (${await userLabel(data.userId)})`, { role: data.role, canSend: data.canSend })
    return { ok: true }
  })

export const removeMember = createServerFn({ method: "POST" })
  .validator(z.object({ mailboxId: z.string(), userId: z.string() }))
  .handler(async ({ data }) => {
    const me = await requireAdminUser()
    await getDb()
      .delete(schema.mailboxMembers)
      .where(and(eq(schema.mailboxMembers.mailboxId, data.mailboxId), eq(schema.mailboxMembers.userId, data.userId)))
    await audit(me.id, "mailbox.member_remove", `${await mailboxLabel(data.mailboxId)} (${await userLabel(data.userId)})`)
    return { ok: true }
  })

export const addAlias = createServerFn({ method: "POST" })
  .validator(z.object({ mailboxId: z.string(), localPart: LOCAL_PART }))
  .handler(async ({ data }) => {
    const me = await requireAdminUser()
    const db = getDb()
    const mailbox = await db.query.mailboxes.findFirst({ where: eq(schema.mailboxes.id, data.mailboxId) })
    if (!mailbox) throw new Error("Mailbox not found.")
    if (await addressTaken(mailbox.domainId, data.localPart)) throw new Error("That address is already in use.")
    await db.insert(schema.aliases).values({ domainId: mailbox.domainId, localPart: data.localPart, mailboxId: mailbox.id })
    await audit(me.id, "alias.create", await mailboxLabel(mailbox.id), { alias: data.localPart })
    return { ok: true }
  })

export const removeAlias = createServerFn({ method: "POST" })
  .validator(z.object({ aliasId: z.string() }))
  .handler(async ({ data }) => {
    const me = await requireAdminUser()
    const db = getDb()
    const [row] = await db.all<{ address: string }>(sql`
      SELECT a.local_part || '@' || d.name AS address FROM aliases a JOIN domains d ON d.id = a.domain_id WHERE a.id = ${data.aliasId}`)
    await db.delete(schema.aliases).where(eq(schema.aliases.id, data.aliasId))
    await audit(me.id, "alias.remove", row?.address ?? data.aliasId)
    return { ok: true }
  })

export const setCatchAll = createServerFn({ method: "POST" })
  .validator(z.object({ domainId: z.string(), mailboxId: z.string().nullable() }))
  .handler(async ({ data }) => {
    const me = await requireAdminUser()
    const db = getDb()
    if (data.mailboxId) {
      const mb = await db.query.mailboxes.findFirst({ where: eq(schema.mailboxes.id, data.mailboxId) })
      if (!mb || mb.domainId !== data.domainId) throw new Error("Pick a mailbox on the same domain.")
    }
    await db.update(schema.domains).set({ catchAllMailboxId: data.mailboxId }).where(eq(schema.domains.id, data.domainId))
    const domain = await db.query.domains.findFirst({ where: eq(schema.domains.id, data.domainId) })
    await audit(me.id, "domain.catch_all", domain?.name ?? data.domainId, {
      to: data.mailboxId ? await mailboxLabel(data.mailboxId) : null,
    })
    return { ok: true }
  })

/* ----------------------------------------------------------------------------- */
/* Audit log                                                                     */
/* ----------------------------------------------------------------------------- */

export const listAudit = createServerFn({ method: "GET" })
  .validator(z.object({ before: z.number().optional() }))
  .handler(async ({ data }) => {
    await requireAdminUser()
    const rows = await getDb()
      .select({
        id: schema.auditLog.id,
        action: schema.auditLog.action,
        target: schema.auditLog.target,
        metaJson: schema.auditLog.metaJson,
        at: schema.auditLog.at,
        userName: schema.user.name,
        userEmail: schema.user.email,
      })
      .from(schema.auditLog)
      .leftJoin(schema.user, eq(schema.user.id, schema.auditLog.userId))
      .where(data.before ? lt(schema.auditLog.at, new Date(data.before)) : undefined)
      .orderBy(desc(schema.auditLog.at))
      .limit(100)
    return rows.map((r) => ({ ...r, at: r.at.getTime() }))
  })

/* ----------------------------------------------------------------------------- */
/* Personal settings                                                             */
/* ----------------------------------------------------------------------------- */

export const getMySettings = createServerFn({ method: "GET" }).handler(async () => {
  const user = await requireUser()
  const rows = await getDb().all<{ id: string; address: string; displayName: string; type: string; signatureHtml: string | null }>(sql`
    SELECT m.id, m.local_part || '@' || d.name AS address, m.display_name AS displayName, m.type, m.signature_html AS signatureHtml
      FROM mailbox_members mm JOIN mailboxes m ON m.id = mm.mailbox_id JOIN domains d ON d.id = m.domain_id
     WHERE mm.user_id = ${user.id}
     ORDER BY m.type = 'shared', address`)
  return {
    user: { id: user.id, name: user.name, email: user.email },
    mailboxes: rows.map((r) => ({ ...r, signatureHtml: r.signatureHtml ?? "" })),
  }
})
