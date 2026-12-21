import { DurableObject } from "cloudflare:workers"

/** One instance per user: fans out realtime mail events over WebSockets. */
export class UserHub extends DurableObject<Env> {
  async fetch(): Promise<Response> {
    return new Response("not implemented", { status: 501 })
  }
}
