import { createFileRoute } from "@tanstack/react-router"
import { and, eq } from "drizzle-orm"
import { getSession } from "@/server/auth"
import { getBlob } from "@/server/blobs"
import { getDb, schema } from "@/server/db/client"

const INLINE_SAFE = /^(image\/(png|jpe?g|gif|webp|avif)|application\/pdf|text\/plain)$/i

export const Route = createFileRoute("/api/attachments/$id")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const session = await getSession(request.headers)
        if (!session) return new Response("unauthorized", { status: 401 })
        const db = getDb()
        const [row] = await db
          .select({
            blobKey: schema.attachments.blobKey,
            filename: schema.attachments.filename,
            mime: schema.attachments.mime,
          })
          .from(schema.attachments)
          .innerJoin(schema.messages, eq(schema.messages.id, schema.attachments.messageId))
          .innerJoin(
            schema.mailboxMembers,
            and(
              eq(schema.mailboxMembers.mailboxId, schema.messages.mailboxId),
              eq(schema.mailboxMembers.userId, session.user.id),
            ),
          )
          .where(eq(schema.attachments.id, params.id))
          .limit(1)
        if (!row) return new Response("not found", { status: 404 })
        const obj = await getBlob(row.blobKey)
        if (!obj) return new Response("not found", { status: 404 })

        const download = new URL(request.url).searchParams.has("download")
        const inline = !download && INLINE_SAFE.test(row.mime)
        const filename = row.filename.replace(/["\\\r\n]/g, "_")
        return new Response(obj.body, {
          headers: {
            "content-type": inline ? row.mime : "application/octet-stream",
            "content-length": String(obj.size),
            "content-disposition": `${inline ? "inline" : "attachment"}; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(row.filename)}`,
            "content-security-policy": "sandbox; default-src 'none'; img-src 'self'; style-src 'unsafe-inline'",
            "x-content-type-options": "nosniff",
            "cache-control": "private, max-age=3600",
          },
        })
      },
    },
  },
})
