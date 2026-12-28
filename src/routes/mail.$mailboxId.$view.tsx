import { Outlet, createFileRoute, notFound, retainSearchParams, useMatchRoute } from "@tanstack/react-router"
import { z } from "zod"
import { cn } from "cn"
import { ThreadList } from "@/components/mail/thread-list"
import { FloatingComposer } from "@/components/compose/floating-composer"
import { ThreadOrderProvider, useMailbox } from "@/components/mail/mail-context"
import { PresenceProvider } from "@/components/mail/presence"
import { listThreads } from "@/server/fns/mail"
import { VIEWS, type View } from "@/lib/mail-views"

const searchSchema = z.object({
  q: z.string().optional(),
  compose: z.string().optional(),
})

export const Route = createFileRoute("/mail/$mailboxId/$view")({
  validateSearch: searchSchema,
  // The open message stays open while the person reads and moves around their mail.
  search: { middlewares: [retainSearchParams(["compose"])] },
  params: {
    parse: (p) => ({ mailboxId: p.mailboxId, view: p.view as View }),
    stringify: (p) => ({ mailboxId: p.mailboxId, view: p.view }),
  },
  beforeLoad: ({ params }) => {
    if (!(VIEWS as readonly string[]).includes(params.view)) throw notFound()
  },
  loaderDeps: ({ search }) => ({ q: search.q }),
  loader: ({ params, deps }) =>
    listThreads({ data: { mailboxId: params.mailboxId, view: params.view, q: deps.q || undefined } }),
  component: MailboxView,
})

function MailboxView() {
  const page = Route.useLoaderData()
  const { mailboxId, view } = Route.useParams()
  const { q, compose } = Route.useSearch()
  const matchRoute = useMatchRoute()
  const threadOpen = Boolean(matchRoute({ to: "/mail/$mailboxId/$view/$threadId", fuzzy: true }))
  const { user, mailbox } = useMailbox(mailboxId)

  return (
    <PresenceProvider mailboxId={mailboxId} userId={user.id} enabled={mailbox?.type === "shared"}>
      <ThreadOrderProvider>
        <div className="flex h-full min-h-0">
          <div
            className={cn(
              "flex min-h-0 w-full flex-col border-r md:w-[22rem] md:shrink-0 lg:w-[26rem]",
              threadOpen && "hidden md:flex",
            )}
          >
            <ThreadList key={`${mailboxId}:${view}:${q ?? ""}`} mailboxId={mailboxId} view={view} q={q} initial={page} />
          </div>
          <div className={cn("min-h-0 min-w-0 flex-1", !threadOpen && "hidden md:block")}>
            <Outlet />
          </div>
          {compose && <FloatingComposer compose={compose} mailboxId={mailboxId} />}
        </div>
      </ThreadOrderProvider>
    </PresenceProvider>
  )
}
