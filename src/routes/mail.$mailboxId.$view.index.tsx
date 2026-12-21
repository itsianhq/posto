import { createFileRoute } from "@tanstack/react-router"
import { EnvelopeSimpleOpenIcon } from "@phosphor-icons/react"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"

export const Route = createFileRoute("/mail/$mailboxId/$view/")({
  component: NothingSelected,
})

function NothingSelected() {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <EnvelopeSimpleOpenIcon />
        </EmptyMedia>
        <EmptyTitle>No conversation selected</EmptyTitle>
        <EmptyDescription>Pick a conversation from the list to read it.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  )
}
