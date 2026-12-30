import { Outlet, createFileRoute, notFound, retainSearchParams, useLocation, useParams } from "@tanstack/react-router"
import { z } from "zod"
import { cn } from "cn"
import { ThreadList } from "@/components/mail/thread-list"
import { FloatingComposer } from "@/components/compose/floating-composer"
import { ThreadOrderProvider, useMailbox } from "@/components/mail/mail-context"
import { ComposeButton, MobileTabBar } from "@/components/mail/mobile-nav"
import { PresenceProvider } from "@/components/mail/presence"
import { ThreadListSkeleton, ThreadReaderSkeleton } from "@/components/mail/skeletons"
import { BackToList } from "@/components/mail/thread-reader"
import { VIEW_META } from "@/components/mail/views"
import { listThreads } from "@/server/fns/mail"
import { VIEWS, isView, type View } from "@/lib/mail-views"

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

/** Where the person is headed. The loaded route lags behind it while its data is on the way. */
function useDestination() {
  const pathname = useLocation({ select: (l) => l.pathname })
  const [, root, mailboxId, view, threadId] = pathname.split("/")
  if (root !== "mail" || !mailboxId || !isView(view)) return null
  return { mailboxId, view, threadId: threadId || null }
}

function MailboxView() {
  const page = Route.useLoaderData()
  const { mailboxId, view } = Route.useParams()
  const { q, compose } = Route.useSearch()
  const { user, mailbox } = useMailbox(mailboxId)

  // Phones show the next screen right away and fill it in when it loads.
  const params = useParams({ strict: false })
  const to = useDestination() ?? { mailboxId, view, threadId: params.threadId ?? null }
  const showReader = to.threadId !== null
  const readerLoading = showReader && to.threadId !== params.threadId
  const listLoading = to.view !== view || to.mailboxId !== mailboxId

  return (
    <PresenceProvider mailboxId={mailboxId} userId={user.id} enabled={mailbox?.type === "shared"}>
      <ThreadOrderProvider>
        <div className="flex h-full min-h-0">
          <div
            className={cn(
              "group/list relative flex min-h-0 w-full flex-col md:w-[22rem] md:shrink-0 md:border-r lg:w-[26rem]",
              showReader && "max-md:hidden",
            )}
          >
            <div className={cn("flex min-h-0 flex-1 flex-col", listLoading && "max-md:hidden")}>
              <ThreadList
                key={`${mailboxId}:${view}:${q ?? ""}`}
                mailboxId={mailboxId}
                view={view}
                q={q}
                initial={page}
              />
            </div>
            {listLoading && <ThreadListSkeleton title={VIEW_META[to.view].label} className="md:hidden" />}
            <div className="relative md:hidden">
              <ComposeButton className="absolute right-4 bottom-full mb-4 group-has-data-selecting/list:hidden" />
              {mailbox && <MobileTabBar mailbox={mailbox} view={to.view} searching={Boolean(q)} />}
            </div>
          </div>
          <div
            className={cn(
              "min-h-0 min-w-0 flex-1",
              showReader
                ? "motion-safe:max-md:animate-in motion-safe:max-md:duration-250 motion-safe:max-md:ease-out motion-safe:max-md:fade-in-0 motion-safe:max-md:slide-in-from-right-24"
                : "max-md:hidden",
            )}
          >
            <div className={cn("h-full", readerLoading && "max-md:hidden")}>
              <Outlet />
            </div>
            {readerLoading && (
              <ThreadReaderSkeleton
                subject={page.threads.find((t) => t.id === to.threadId)?.subject}
                back={<BackToList mailboxId={to.mailboxId} view={to.view} q={q} />}
                className="md:hidden"
              />
            )}
          </div>
          {compose && <FloatingComposer compose={compose} mailboxId={mailboxId} />}
        </div>
      </ThreadOrderProvider>
    </PresenceProvider>
  )
}
