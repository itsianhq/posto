import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { admin } from "better-auth/plugins"
import { tanstackStartCookies } from "better-auth/tanstack-start"
import { getDb, schema } from "@/server/db/client"
import { getSetting, optionalSecret } from "@/server/settings"

function createAuth(secret: string) {
  return betterAuth({
    secret,
    database: drizzleAdapter(getDb(), { provider: "sqlite", schema }),
    emailAndPassword: {
      enabled: true,
      // Accounts are created by the setup wizard and by admin invites only.
      disableSignUp: true,
      minPasswordLength: 10,
    },
    trustedOrigins: (request) =>
      request ? [new URL(request.url).origin] : [],
    advanced: {
      database: { generateId: () => crypto.randomUUID() },
    },
    plugins: [
      admin({
        defaultRole: "member",
        bannedUserMessage: "Your account has been disabled. Ask an admin to turn it back on.",
      }),
      tanstackStartCookies(),
    ],
  })
}

export type Auth = ReturnType<typeof createAuth>

let cached: { secret: string; auth: Auth } | null = null

/**
 * Better Auth needs a secret. Deployments may set BETTER_AUTH_SECRET; otherwise
 * the setup wizard generates one and stores it in D1 so deploy needs zero inputs.
 */
export async function getAuth(): Promise<Auth> {
  const secret =
    optionalSecret("BETTER_AUTH_SECRET") ?? (await getSetting("auth_secret"))
  if (!secret) throw new AuthNotConfiguredError()
  if (cached?.secret !== secret) cached = { secret, auth: createAuth(secret) }
  return cached.auth
}

export class AuthNotConfiguredError extends Error {
  constructor() {
    super("Posto is not set up yet")
  }
}

export async function getSession(headers: Headers) {
  try {
    const auth = await getAuth()
    return await auth.api.getSession({ headers })
  } catch (err) {
    if (err instanceof AuthNotConfiguredError) return null
    throw err
  }
}
