import { createFileRoute } from "@tanstack/react-router"
import { MailOpen01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"

export const Route = createFileRoute("/mail/$mailboxId/$view/")({
  component: NothingSelected,
})

function NothingSelected() {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <HugeiconsIcon icon={MailOpen01Icon} strokeWidth={2} />
        </EmptyMedia>
        <EmptyTitle>No conversation selected</EmptyTitle>
        <EmptyDescription>Pick a conversation from the list to read it.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
