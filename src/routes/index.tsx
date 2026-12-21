import { createFileRoute, redirect } from "@tanstack/react-router"

export const Route = createFileRoute("/")({
  beforeLoad: ({ context }) => {
    if (!context.boot.setupCompleted) throw redirect({ to: "/setup" })
    if (!context.boot.user) throw redirect({ to: "/login" })
    throw redirect({ to: "/mail" })
  },
})
