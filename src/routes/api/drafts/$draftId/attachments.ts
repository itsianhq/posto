import { createFileRoute } from "@tanstack/react-router"
import { and, eq, sum } from "drizzle-orm"
import { getSession } from "@/server/auth"
import { blobKeys, putBlob } from "@/server/blobs"
import { getDb, schema } from "@/server/db/client"
import { MAX_MESSAGE_BYTES } from "@/server/mail/compose"

export const Route = createFileRoute("/api/drafts/$draftId/attachments")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const session = await getSession(request.headers)
        if (!session) return Response.json({ message: "Please sign in again." }, { status: 401 })
        const db = getDb()
        const draft = await db.query.messages.findFirst({
          where: and(eq(schema.messages.id, params.draftId), eq(schema.messages.isDraft, true)),
        })
        if (!draft || draft.createdBy !== session.user.id) {
          return Response.json({ message: "Draft not found." }, { status: 404 })
        }

        const size = Number(request.headers.get("content-length") ?? "0")
        if (!request.body || !Number.isFinite(size) || size <= 0) {
          return Response.json({ message: "Empty file." }, { status: 400 })
        }
        const [used] = await db
          .select({ total: sum(schema.attachments.size) })
          .from(schema.attachments)
          .where(eq(schema.attachments.messageId, draft.id))
        if (Number(used?.total ?? 0) + size > MAX_MESSAGE_BYTES * 0.72) {
          return Response.json({ message: "Attachments can add up to about 18 MB per message." }, { status: 413 })
        }

        const filename = decodeURIComponent(request.headers.get("x-filename") ?? "attachment").slice(0, 200) || "attachment"
        const mime = (request.headers.get("content-type") ?? "application/octet-stream").split(";")[0]!.trim()
        const id = crypto.randomUUID()
        const key = blobKeys.attachment(draft.id, id)
        await putBlob(key, request.body, mime)
        await db.insert(schema.attachments).values({ id, messageId: draft.id, filename, mime, size, blobKey: key })
        return Response.json({ id, filename, size, mime })
      },
    },
  },
})
