import { toast } from "@/components/ui/toast"
import { undoThreadMove, type ThreadMove } from "@/server/fns/mail"

const UNDO_MS = 8000

/** Says what happened to the conversations and, if they moved, offers to put them back. */
export function toastMove(
  label: string,
  { mailboxId, move, onUndone }: { mailboxId: string; move: ThreadMove | null; onUndone: () => void | Promise<void> },
) {
  if (!move) {
    toast(label)
    return
  }
  toast(label, {
    duration: UNDO_MS,
    action: {
      label: "Undo",
      onAction: async () => {
        try {
          await undoThreadMove({ data: { mailboxId, ...move } })
          await onUndone()
        } catch (err) {
          toast.error(err instanceof Error ? err.message : String(err))
        }
      },
    },
  })
}
