import { useEffect, useState } from "react"
import { useNavigate } from "@tanstack/react-router"
import { MinusIcon, XIcon } from "@phosphor-icons/react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { Composer } from "@/components/compose/composer"
import type { View } from "@/lib/mail-views"
import { createDraft, getDraft, listSendableMailboxes, type DraftView } from "@/server/fns/compose"

type Sendable = Awaited<ReturnType<typeof listSendableMailboxes>>

// Effects can run twice for one mount, so share in-flight loads instead of starting two.
const inflight = new Map<string, Promise<DraftView>>()

function loadDraft(compose: string, mailboxId: string) {
  const key = compose === "new" ? `new:${mailboxId}` : compose
  let p = inflight.get(key)
  if (!p) {
    p = compose === "new"
      ? createDraft({ data: { mailboxId, mode: "new" } })
      : getDraft({ data: { draftId: compose } })
    inflight.set(key, p)
    void p.finally(() => setTimeout(() => inflight.delete(key), 0)).catch(() => {})
  }
  return p
}

export function FloatingComposer({ compose, mailboxId, view }: { compose: string; mailboxId: string; view: View }) {
  const navigate = useNavigate()
  const [draft, setDraft] = useState<DraftView | null>(null)
  const [sendable, setSendable] = useState<Sendable>([])
  const [minimized, setMinimized] = useState(false)

  const setParam = (value: string | undefined) =>
    navigate({
      to: "/mail/$mailboxId/$view",
      params: { mailboxId, view },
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
      .then(async (d) => {
        if (!active) return
        setDraft(d)
        if (compose === "new") await setParam(d.id)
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

  const close = () => void setParam(undefined)

  return (
    <section
      aria-label="New message"
      className={cn(
        "fixed z-40 flex flex-col overflow-hidden border bg-card shadow-2xl",
        "inset-0 md:inset-auto md:right-4 md:bottom-0 md:w-[min(40rem,calc(100vw-2rem))] md:rounded-t-lg",
        minimized ? "md:h-10" : "md:h-[min(36rem,calc(100vh-4rem))]",
      )}
    >
      <header className="flex h-10 shrink-0 items-center gap-1 border-b bg-muted/50 px-3">
        <button type="button" className="min-w-0 flex-1 truncate text-left text-sm font-medium" onClick={() => setMinimized((m) => !m)}>
          New message
        </button>
        <Button variant="ghost" size="icon-sm" aria-label={minimized ? "Expand" : "Minimize"} className="hidden md:inline-flex" onClick={() => setMinimized((m) => !m)}>
          <MinusIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="Close and save draft" onClick={close}>
          <XIcon />
        </Button>
      </header>
      <div className={cn("min-h-0 flex-1", minimized && "md:hidden")}>
        {draft ? (
          <Composer
            key={draft.id}
            draft={draft}
            variant="floating"
            sendable={sendable}
            onClose={close}
            onUndone={(r) => {
              void navigate({
                to: "/mail/$mailboxId/$view",
                params: { mailboxId: r.mailboxId, view },
                search: (prev: Record<string, unknown>) => ({ ...prev, compose: r.draftId }),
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
