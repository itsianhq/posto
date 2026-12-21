import { env } from "cloudflare:workers"

// The single place that touches R2, so encryption at rest can be added here later.

function datePrefix(d = new Date()) {
  return `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`
}

export const blobKeys = {
  raw: (d?: Date) => `raw/${datePrefix(d)}/${crypto.randomUUID()}.eml`,
  body: (messageId: string, kind: "text" | "html") =>
    `body/${messageId}.${kind === "html" ? "html" : "txt"}`,
  attachment: (messageId: string, attachmentId: string) =>
    `att/${messageId}/${attachmentId}`,
  upload: (userId: string) => `upload/${userId}/${crypto.randomUUID()}`,
}

export async function putBlob(
  key: string,
  value: ReadableStream | ArrayBuffer | ArrayBufferView | string,
  contentType?: string,
) {
  await env.BLOBS.put(key, value, {
    httpMetadata: contentType ? { contentType } : undefined,
  })
}

export async function getBlob(key: string) {
  return env.BLOBS.get(key)
}

export async function getBlobText(key: string) {
  const obj = await env.BLOBS.get(key)
  return obj ? obj.text() : null
}

export async function deleteBlobs(keys: string[]) {
  if (keys.length > 0) await env.BLOBS.delete(keys)
}
