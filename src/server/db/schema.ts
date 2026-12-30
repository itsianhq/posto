import { sql } from "drizzle-orm"
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core"
import { FOLDERS } from "@/lib/mail-views"

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID())
const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`)
const updatedAt = () =>
  integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .default(sql`(unixepoch() * 1000)`)
    .$onUpdate(() => new Date())

/* -------------------------------------------------------------------------- */
/* Better Auth (email + password, admin plugin)                               */
/* -------------------------------------------------------------------------- */

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" })
    .notNull()
    .default(false),
  image: text("image"),
  role: text("role").default("member"),
  banned: integer("banned", { mode: "boolean" }).default(false),
  banReason: text("ban_reason"),
  banExpires: integer("ban_expires", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    impersonatedBy: text("impersonated_by"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("session_user_idx").on(t.userId)],
)

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp_ms",
    }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", {
      mode: "timestamp_ms",
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("account_user_idx").on(t.userId)],
)

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
)

/* -------------------------------------------------------------------------- */
/* Instance                                                                   */
/* -------------------------------------------------------------------------- */

/** Key/value instance settings: team name, setup state, generated secrets. */
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: updatedAt(),
})

export const domains = sqliteTable("domains", {
  id: id(),
  name: text("name").notNull().unique(),
  zoneId: text("zone_id").notNull(),
  routingStatus: text("routing_status", {
    enum: ["pending", "ready", "error"],
  })
    .notNull()
    .default("pending"),
  sendingStatus: text("sending_status", {
    enum: ["pending", "ready", "error"],
  })
    .notNull()
    .default("pending"),
  catchAllMailboxId: text("catch_all_mailbox_id"),
  lastError: text("last_error"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
})

export const mailboxes = sqliteTable(
  "mailboxes",
  {
    id: id(),
    domainId: text("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    localPart: text("local_part").notNull(),
    displayName: text("display_name").notNull(),
    type: text("type", { enum: ["personal", "shared"] }).notNull(),
    signatureHtml: text("signature_html"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [uniqueIndex("mailbox_address_uniq").on(t.domainId, t.localPart)],
)

export const mailboxMembers = sqliteTable(
  "mailbox_members",
  {
    mailboxId: text("mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: text("role", { enum: ["owner", "member"] })
      .notNull()
      .default("member"),
    canSend: integer("can_send", { mode: "boolean" }).notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.mailboxId, t.userId] }),
    index("mailbox_members_user_idx").on(t.userId),
  ],
)

export const aliases = sqliteTable(
  "aliases",
  {
    id: id(),
    domainId: text("domain_id")
      .notNull()
      .references(() => domains.id, { onDelete: "cascade" }),
    localPart: text("local_part").notNull(),
    mailboxId: text("mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("alias_address_uniq").on(t.domainId, t.localPart)],
)

export const invites = sqliteTable("invites", {
  id: id(),
  email: text("email").notNull(),
  role: text("role", { enum: ["admin", "member"] })
    .notNull()
    .default("member"),
  tokenHash: text("token_hash").notNull().unique(),
  mailboxIdsJson: text("mailbox_ids_json").notNull().default("[]"),
  invitedBy: text("invited_by").references(() => user.id, {
    onDelete: "set null",
  }),
  expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
  acceptedAt: integer("accepted_at", { mode: "timestamp_ms" }),
  createdAt: createdAt(),
})

/* -------------------------------------------------------------------------- */
/* Mail                                                                       */
/* -------------------------------------------------------------------------- */

export { FOLDERS, type Folder } from "@/lib/mail-views"

export const threads = sqliteTable(
  "threads",
  {
    id: id(),
    mailboxId: text("mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    subject: text("subject").notNull().default(""),
    subjectNorm: text("subject_norm").notNull().default(""),
    snippet: text("snippet").notNull().default(""),
    participantsJson: text("participants_json").notNull().default("[]"),
    folder: text("folder", { enum: FOLDERS }).notNull().default("inbox"),
    starred: integer("starred", { mode: "boolean" }).notNull().default(false),
    hasAttachments: integer("has_attachments", { mode: "boolean" })
      .notNull()
      .default(false),
    messageCount: integer("message_count").notNull().default(0),
    lastMessageAt: integer("last_message_at", { mode: "timestamp_ms" })
      .notNull()
      .default(sql`(unixepoch() * 1000)`),
    // shared-inbox collaboration
    status: text("status", { enum: ["open", "closed"] }),
    assigneeUserId: text("assignee_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("threads_list_idx").on(t.mailboxId, t.folder, t.lastMessageAt),
    index("threads_subject_idx").on(t.mailboxId, t.subjectNorm),
    index("threads_assignee_idx").on(t.assigneeUserId),
  ],
)

export const messages = sqliteTable(
  "messages",
  {
    id: id(),
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    mailboxId: text("mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    direction: text("direction", { enum: ["in", "out"] }).notNull(),
    isDraft: integer("is_draft", { mode: "boolean" }).notNull().default(false),
    /** RFC 5322 Message-ID, including angle brackets. */
    rfcMessageId: text("rfc_message_id"),
    inReplyTo: text("in_reply_to"),
    referencesJson: text("references_json").notNull().default("[]"),
    fromJson: text("from_json").notNull().default("null"),
    toJson: text("to_json").notNull().default("[]"),
    ccJson: text("cc_json").notNull().default("[]"),
    bccJson: text("bcc_json").notNull().default("[]"),
    replyToJson: text("reply_to_json").notNull().default("[]"),
    subject: text("subject").notNull().default(""),
    snippet: text("snippet").notNull().default(""),
    textBody: text("text_body"),
    htmlBody: text("html_body"),
    textBlobKey: text("text_blob_key"),
    htmlBlobKey: text("html_blob_key"),
    rawBlobKey: text("raw_blob_key"),
    size: integer("size").notNull().default(0),
    sentAt: integer("sent_at", { mode: "timestamp_ms" }),
    receivedAt: integer("received_at", { mode: "timestamp_ms" }),
    authSpf: text("auth_spf"),
    authDkim: text("auth_dkim"),
    authDmarc: text("auth_dmarc"),
    composeMode: text("compose_mode", { enum: ["new", "reply", "reply_all", "forward"] }),
    sourceMessageId: text("source_message_id"),
    deliveryStatus: text("delivery_status", {
      enum: [
        "queued",
        "sending",
        "sent",
        "delivered",
        "deferred",
        "bounced",
        "failed",
        "rejected",
        "complained",
      ],
    }),
    deliveryDetail: text("delivery_detail"),
    createdBy: text("created_by").references(() => user.id, {
      onDelete: "set null",
    }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index("messages_thread_idx").on(t.threadId, t.createdAt),
    index("messages_rfc_idx").on(t.mailboxId, t.rfcMessageId),
  ],
)

export const attachments = sqliteTable(
  "attachments",
  {
    id: id(),
    messageId: text("message_id")
      .notNull()
      .references(() => messages.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    blobKey: text("blob_key").notNull(),
    contentId: text("content_id"),
    inline: integer("inline", { mode: "boolean" }).notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("attachments_message_idx").on(t.messageId)],
)

/** Read state is per user, so shared inboxes keep individual unread counts. */
export const threadReads = sqliteTable(
  "thread_reads",
  {
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    readAt: integer("read_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.threadId, t.userId] })],
)

export const labels = sqliteTable(
  "labels",
  {
    id: id(),
    mailboxId: text("mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    color: text("color").notNull().default("neutral"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("labels_name_uniq").on(t.mailboxId, t.name)],
)

export const threadLabels = sqliteTable(
  "thread_labels",
  {
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    labelId: text("label_id")
      .notNull()
      .references(() => labels.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.threadId, t.labelId] }),
    index("thread_labels_label_idx").on(t.labelId),
  ],
)

/**
 * Browsers that asked for push notifications. Tied to the session, so signing out, changing
 * the password or disabling the account also stops mail showing up on that device.
 */
export const pushSubscriptions = sqliteTable(
  "push_subscriptions",
  {
    endpoint: text("endpoint").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    sessionId: text("session_id")
      .notNull()
      .references(() => session.id, { onDelete: "cascade" }),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("push_subscriptions_user_idx").on(t.userId),
    index("push_subscriptions_session_idx").on(t.sessionId),
  ],
)

/** Internal notes on shared-inbox threads. Never emailed. */
export const notes = sqliteTable(
  "notes",
  {
    id: id(),
    threadId: text("thread_id")
      .notNull()
      .references(() => threads.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("notes_thread_idx").on(t.threadId, t.createdAt)],
)

export const contacts = sqliteTable(
  "contacts",
  {
    mailboxId: text("mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    email: text("email").notNull(),
    name: text("name"),
    useCount: integer("use_count").notNull().default(0),
    lastUsedAt: integer("last_used_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.mailboxId, t.email] })],
)

export const blockedSenders = sqliteTable(
  "blocked_senders",
  {
    mailboxId: text("mailbox_id")
      .notNull()
      .references(() => mailboxes.id, { onDelete: "cascade" }),
    pattern: text("pattern").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.mailboxId, t.pattern] })],
)

export const auditLog = sqliteTable(
  "audit_log",
  {
    id: id(),
    userId: text("user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    action: text("action").notNull(),
    target: text("target"),
    metaJson: text("meta_json").notNull().default("{}"),
    at: createdAt(),
  },
  (t) => [index("audit_log_at_idx").on(t.at)],
)
