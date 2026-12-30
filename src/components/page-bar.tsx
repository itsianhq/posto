import { Link } from "@tanstack/react-router"
import { ArrowLeft02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { cn } from "cn"
import { Button } from "@/components/ui/button"

/** Top bar of the pages outside mail. It stays in place while the page scrolls under it. */
export function PageBar({
  title,
  subtitle,
  width,
  children,
}: {
  title: string
  subtitle?: string
  /** Max-width class shared with the page body. */
  width: string
  children?: React.ReactNode
}) {
  return (
    <header className="sticky top-0 z-10 border-b bg-background pt-safe">
      <div className={cn("mx-auto flex flex-wrap items-center gap-x-4 px-4 max-md:px-2 md:py-3", width)}>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Back to mail"
          className="max-md:my-1.5 md:w-auto md:gap-1.5 md:px-2.5"
          render={<Link to="/mail" />}
        >
          <HugeiconsIcon icon={ArrowLeft02Icon} strokeWidth={2} />
          <span className="max-md:hidden">Mail</span>
        </Button>
        <div className="flex min-w-0 flex-col leading-tight max-md:-ml-3">
          <h1 className="truncate text-sm font-semibold max-md:text-lg">{title}</h1>
          {subtitle && <span className="truncate text-xs text-muted-foreground">{subtitle}</span>}
        </div>
        {children}
      </div>
    </header>
  )
}
