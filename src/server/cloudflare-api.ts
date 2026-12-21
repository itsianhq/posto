const API = "https://api.cloudflare.com/client/v4"

export class CloudflareApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly errors: Array<{ code: number | string; message: string }> = [],
  ) {
    super(message)
  }
}

type Envelope<T> = {
  success: boolean
  result: T
  errors?: Array<{ code: number | string; message: string }>
  result_info?: { page: number; total_pages?: number }
}

export const SENDING_EVENTS = [
  "message.delivered",
  "message.deferred",
  "message.bounced",
  "message.failed",
  "message.rejected",
  "message.complained",
] as const

export function createCloudflareApi(token: string) {
  async function call<T>(
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<T> {
    const res = await fetch(`${API}${path}`, {
      method: init.method ?? "GET",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    })
    const data = (await res.json().catch(() => null)) as Envelope<T> | null
    if (!res.ok || !data?.success) {
      const errors = data?.errors ?? []
      const message =
        errors.map((e) => `${e.message} [${e.code}]`).join("; ") ||
        `Cloudflare API ${res.status} on ${path}`
      throw new CloudflareApiError(message, res.status, errors)
    }
    return data.result
  }

  async function paged<T>(path: string): Promise<T[]> {
    const out: T[] = []
    for (let page = 1; page <= 20; page++) {
      const sep = path.includes("?") ? "&" : "?"
      const res = await fetch(`${API}${path}${sep}page=${page}&per_page=50`, {
        headers: { authorization: `Bearer ${token}` },
      })
      const data = (await res.json().catch(() => null)) as Envelope<
        T[]
      > | null
      if (!res.ok || !data?.success) {
        throw new CloudflareApiError(
          data?.errors?.map((e) => e.message).join("; ") ||
            `Cloudflare API ${res.status} on ${path}`,
          res.status,
          data?.errors,
        )
      }
      out.push(...data.result)
      const total = data.result_info?.total_pages ?? 1
      if (page >= total || data.result.length === 0) break
    }
    return out
  }

  return {
    verifyToken: () =>
      call<{ id: string; status: string }>("/user/tokens/verify"),

    listAccounts: () => paged<{ id: string; name: string }>("/accounts"),

    getWorkersSubdomain: (accountId: string) =>
      call<{ subdomain: string }>(`/accounts/${accountId}/workers/subdomain`),

    getWorkerScript: (accountId: string, script: string) =>
      call<unknown>(`/accounts/${accountId}/workers/services/${script}`),

    listWorkerDomains: (accountId: string, hostname: string) =>
      paged<{ hostname: string; service: string; zone_id: string }>(
        `/accounts/${accountId}/workers/domains?hostname=${encodeURIComponent(hostname)}`,
      ),

    listZones: (accountId: string) =>
      paged<{ id: string; name: string; status: string }>(
        `/zones?account.id=${accountId}`,
      ),

    listMxRecords: (zoneId: string, name: string) =>
      paged<{ id: string; type: string; name: string; content: string }>(
        `/zones/${zoneId}/dns_records?type=MX&name=${encodeURIComponent(name)}`,
      ),

    getEmailRouting: (zoneId: string) =>
      call<{ enabled: boolean; status: string; name: string }>(
        `/zones/${zoneId}/email/routing`,
      ),

    enableEmailRouting: (zoneId: string) =>
      call<{ enabled: boolean; status: string }>(
        `/zones/${zoneId}/email/routing/dns`,
        { method: "POST", body: {} },
      ),

    setCatchAllToWorker: (zoneId: string, script: string) =>
      call<{ id: string }>(`/zones/${zoneId}/email/routing/rules/catch_all`, {
        method: "PUT",
        body: {
          name: "Posto catch-all",
          enabled: true,
          matchers: [{ type: "all" }],
          actions: [{ type: "worker", value: [script] }],
        },
      }),

    listSendingDomains: (zoneId: string) =>
      call<Array<{ id: string; name: string; enabled: boolean }>>(
        `/zones/${zoneId}/email/sending/subdomains`,
      ),

    createSendingDomain: (zoneId: string, name: string) =>
      call<{ id: string; name: string }>(
        `/zones/${zoneId}/email/sending/subdomains`,
        { method: "POST", body: { name } },
      ),

    createSendingDns: (zoneId: string, sendingId: string) =>
      call<unknown>(`/zones/${zoneId}/email/sending/subdomains/${sendingId}/dns`, {
        method: "POST",
        body: {},
      }),

    getSendingDnsStatus: (zoneId: string, sendingId: string) =>
      call<{ status: string; errors: Array<{ code: string }> }>(
        `/zones/${zoneId}/email/sending/subdomains/${sendingId}/dns/status`,
      ),

    listQueues: (accountId: string) =>
      paged<{
        queue_id: string
        queue_name: string
        consumers?: Array<{ script?: string; service?: string }>
      }>(`/accounts/${accountId}/queues`),

    listEventSubscriptions: (accountId: string, queueId: string) =>
      paged<{ id: string; name: string; source: { domain?: string } }>(
        `/accounts/${accountId}/event_subscriptions/subscriptions?queue_id=${queueId}`,
      ),

    createSendingEventSubscription: (
      accountId: string,
      args: { queueId: string; zoneId: string; domain: string },
    ) =>
      call<{ id: string }>(
        `/accounts/${accountId}/event_subscriptions/subscriptions`,
        {
          method: "POST",
          body: {
            name: `posto ${args.domain}`,
            enabled: true,
            source: {
              type: "email.sending",
              zone_id: args.zoneId,
              domain: args.domain,
            },
            destination: { type: "queues.queue", queue_id: args.queueId },
            events: SENDING_EVENTS,
          },
        },
      ),
  }
}

export type CloudflareApi = ReturnType<typeof createCloudflareApi>
