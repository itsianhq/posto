import { createFileRoute } from "@tanstack/react-router"
import { ThreadReader } from "@/components/mail/thread-reader"
import { getThread } from "@/server/fns/mail"

export const Route = createFileRoute("/mail/$mailboxId/$view/$threadId")({
  loader: ({ params }) => getThread({ data: { threadId: params.threadId } }),
  component: ThreadRoute,
})

function ThreadRoute() {
  const data = Route.useLoaderData()
  const { mailboxId, view } = Route.useParams()
  return <ThreadReader key={data.thread.id} data={data} mailboxId={mailboxId} view={view} />
}
