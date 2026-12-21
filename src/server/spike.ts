/**
 * Temporary milestone-0 endpoints for verifying Email Service behaviour.
 * Guarded by the SPIKE_TOKEN secret; disabled when it is unset. Remove after the spike.
 */
export async function handleSpike(
  request: Request,
  env: Env,
): Promise<Response | null> {
  const url = new URL(request.url)
  if (!url.pathname.startsWith("/__spike/")) return null

  const token = (env as unknown as { SPIKE_TOKEN?: string }).SPIKE_TOKEN
  if (!token || request.headers.get("authorization") !== `Bearer ${token}`) {
    return new Response("not found", { status: 404 })
  }

  if (url.pathname === "/__spike/send" && request.method === "POST") {
    const body = (await request.json()) as {
      from: string
      to: string
      subject: string
      text: string
      html?: string
      headers?: Record<string, string>
    }
    try {
      const result = await env.EMAIL.send(body)
      return Response.json({ ok: true, result })
    } catch (err) {
      const e = err as Error & { code?: string }
      return Response.json(
        { ok: false, code: e.code, message: e.message },
        { status: 500 },
      )
    }
  }

  if (url.pathname === "/__spike/get" && request.method === "GET") {
    const key = url.searchParams.get("key") ?? "spike/inbound/latest.json"
    const obj = await env.BLOBS.get(key)
    if (!obj) return new Response("missing", { status: 404 })
    return new Response(obj.body)
  }

  if (url.pathname === "/__spike/list" && request.method === "GET") {
    const prefix = url.searchParams.get("prefix") ?? "spike/"
    const list = await env.BLOBS.list({ prefix })
    return Response.json(list.objects.map((o) => ({ key: o.key, size: o.size })))
  }

  return new Response("not found", { status: 404 })
}
