import { useEffect, useRef, useState } from "react"
import { useNavigate, useRouter } from "@tanstack/react-router"
import { Cancel01Icon, MinusSignIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { Composer, MOBILE_COMPOSER, type ComposerHandle } from "@/components/compose/composer"
import { useIsMobile } from "@/hooks/use-mobile"
import { getDraft, listSendableMailboxes, prepareDraft, type DraftView } from "@/server/fns/compose"

type Sendable = Awaited<ReturnType<typeof listSendableMailboxes>>

function loadDraft(compose: string, mailboxId: string) {
  return compose === "new"
    ? prepareDraft({ data: { mailboxId, mode: "new" } })
    : getDraft({ data: { draftId: compose } })
}

export function FloatingComposer({ compose, mailboxId }: { compose: string; mailboxId: string }) {
  const navigate = useNavigate()
  const router = useRouter()
  const [draft, setDraft] = useState<DraftView | null>(null)
  const [sendable, setSendable] = useState<Sendable>([])
  const [minimized, setMinimized] = useState(false)
  const isMobile = useIsMobile()

  const setParam = (value: string | undefined) =>
    navigate({
      to: ".",
      search: (prev: Record<string, unknown>) => ({ ...prev, compose: value }),
      replace: true,
    })

  useEffect(() => {
    let active = true
    void listSendableMailboxes().then((rows) => active && setSendable(rows))
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (draft && draft.id === compose) return
    let active = true
    loadDraft(compose, mailboxId)
      .then((d) => {
        if (!active) return
        setDraft(d)
        setMinimized(false)
      })
      .catch(async (err) => {
        if (!active) return
        toast.error(err instanceof Error ? err.message : String(err))
        await setParam(undefined)
      })
    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [compose])

  const composer = useRef<ComposerHandle>(null)
  const dismiss = () => void setParam(undefined).then(() => router.invalidate())

  async function close() {
    const result = await composer.current?.flush()
    if (result === "error") {
      toast.error("Couldn't save this draft. Check your connection and try again.")
      return
    }
    await setParam(undefined)
    if (result === "saved") {
      toast("Draft saved")
      await router.invalidate()
    }
  }

  return (
    <section
      aria-label="New message"
      className={cn(
        "flex flex-col overflow-hidden",
        isMobile
          ? MOBILE_COMPOSER
          : "fixed right-4 bottom-0 z-40 w-[min(40rem,calc(100vw-2rem))] rounded-t-2xl border bg-card shadow-2xl",
        !isMobile && (minimized ? "h-10" : "h-[min(36rem,calc(100vh-4rem))]"),
      )}
    >
      {!isMobile && (
        <header className="flex h-10 shrink-0 items-center gap-1 border-b bg-muted/50 px-3">
          <button
            type="button"
            className="min-w-0 flex-1 truncate text-left text-sm font-medium"
            onClick={() => setMinimized((m) => !m)}
          >
            New message
          </button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={minimized ? "Expand" : "Minimize"}
            onClick={() => setMinimized((m) => !m)}
          >
            <HugeiconsIcon icon={MinusSignIcon} strokeWidth={2} />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Close and save draft" onClick={close}>
            <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
          </Button>
        </header>
      )}
      <div className={cn("min-h-0 flex-1", minimized && !isMobile && "hidden")}>
        {draft ? (
          <Composer
            key={draft.id}
            draft={draft}
            variant={isMobile ? "screen" : "floating"}
            title="New message"
            onDismiss={close}
            sendable={sendable}
            handle={composer}
            onSaved={(id) => void setParam(id).then(() => router.invalidate())}
            onClose={dismiss}
            onUndone={(r) => {
              // Reopen it wherever the person is now, unless they left mail.
              if (router.state.location.pathname.startsWith("/mail/")) {
                void setParam(r.draftId)
                return
              }
              void navigate({
                to: "/mail/$mailboxId/$view",
                params: { mailboxId: r.mailboxId, view: "drafts" },
                search: { compose: r.draftId },
              })
            }}
          />
        ) : (
          <div className="flex h-full items-center justify-center">
            <Spinner />
          </div>
        )}
      </div>
    </section>
  )
}
