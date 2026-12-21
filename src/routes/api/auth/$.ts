import { createFileRoute } from "@tanstack/react-router"
import { AuthNotConfiguredError, getAuth } from "@/server/auth"

async function handle({ request }: { request: Request }) {
  try {
    const auth = await getAuth()
    return auth.handler(request)
  } catch (err) {
    if (err instanceof AuthNotConfiguredError) {
      return Response.json({ message: err.message }, { status: 503 })
    }
    throw err
  }
}

export const Route = createFileRoute("/api/auth/$")({
  server: { handlers: { GET: handle, POST: handle } },
})
