import { useState } from "react"
import { Link, useParams, useRouter, type ErrorComponentProps } from "@tanstack/react-router"
import { AlertCircleIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Button } from "@/components/ui/button"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty"
import { Spinner } from "@/components/ui/spinner"
import { isView } from "@/lib/mail-views"

function describe(error: unknown) {
  const message = error instanceof Error ? error.message : ""
  if (/conversation not found/i.test(message)) {
    return {
      title: "This conversation is gone",
      description: "It may have been deleted, or the link may be wrong.",
      retry: false,
    }
  }
  if (/have access/i.test(message)) {
    return {
      title: "You can't open this mailbox",
      description: "Ask an admin to give you access to it.",
      retry: false,
    }
  }
  return {
    title: "Couldn't load this",
    description: "Check your connection and try again.",
    retry: true,
  }
}

/** Shown in place of the route that failed; its parent routes stay on screen. */
export function RouteError({ error, reset }: ErrorComponentProps) {
  const router = useRouter()
  const { mailboxId, view, threadId } = useParams({ strict: false })
  const [retrying, setRetrying] = useState(false)
  const { title, description, retry } = describe(error)

  async function tryAgain() {
    setRetrying(true)
    try {
      await router.invalidate()
      reset()
    } finally {
      setRetrying(false)
    }
  }

  return (
    <Empty className="h-full min-h-[60svh]">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <HugeiconsIcon icon={AlertCircleIcon} strokeWidth={2} />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row justify-center">
        {retry && (
          <Button onClick={tryAgain} disabled={retrying}>
            {retrying && <Spinner data-icon="inline-start" />}
            Try again
          </Button>
        )}
        {threadId && mailboxId && view && isView(view) ? (
          <Button variant="outline" render={<Link to="/mail/$mailboxId/$view" params={{ mailboxId, view }} />}>
            Back to list
          </Button>
        ) : (
          <Button variant="outline" render={<Link to="/mail" />}>
            Go to mail
          </Button>
        )}
      </EmptyContent>
    </Empty>
  )
}
