import { CloudflareApiError, type CloudflareApi } from "@/server/cloudflare-api"

export type Ownership = { accountId: string; accountName: string; workerName: string }

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"])

/**
 * A fresh deployment is reachable by anyone who finds its URL, so the person
 * claiming it must hold a Cloudflare token for the account that runs this Worker.
 */
export async function resolveOwnership(
  api: CloudflareApi,
  host: string,
  devWorkerName = "posto",
): Promise<Ownership | null> {
  const hostname = host.split(":")[0]!.toLowerCase()
  const accounts = await api.listAccounts()

  for (const account of accounts) {
    const workerName = await matchWorker(api, account.id, hostname, devWorkerName)
    if (workerName) {
      return { accountId: account.id, accountName: account.name, workerName }
    }
  }
  return null
}

async function matchWorker(
  api: CloudflareApi,
  accountId: string,
  hostname: string,
  devWorkerName: string,
): Promise<string | null> {
  if (LOCAL_HOSTS.has(hostname)) {
    return (await workerExists(api, accountId, devWorkerName))
      ? devWorkerName
      : null
  }

  if (hostname.endsWith(".workers.dev")) {
    const [script, subdomain] = hostname.split(".")
    if (!script || !subdomain) return null
    const account = await api.getWorkersSubdomain(accountId).catch(() => null)
    if (account?.subdomain.toLowerCase() !== subdomain) return null
    return (await workerExists(api, accountId, script)) ? script : null
  }

  const domains = await api.listWorkerDomains(accountId, hostname).catch(() => [])
  return domains.find((d) => d.hostname.toLowerCase() === hostname)?.service ?? null
}

async function workerExists(api: CloudflareApi, accountId: string, script: string) {
  try {
    await api.getWorkerScript(accountId, script)
    return true
  } catch (err) {
    if (err instanceof CloudflareApiError && (err.status === 404 || err.status === 403))
      return false
    throw err
  }
}
