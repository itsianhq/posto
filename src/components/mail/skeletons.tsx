import { cn } from "cn"
import { Skeleton } from "@/components/ui/skeleton"

/** Shown the moment a folder is tapped, until its conversations arrive. */
export function ThreadListSkeleton({ title, className }: { title: string; className?: string }) {
  return (
    <div className={cn("flex min-h-0 flex-1 flex-col overflow-hidden", className)} aria-busy="true">
      <div className="flex h-14 shrink-0 items-center px-4 pt-safe text-2xl font-bold tracking-tight box-content">
        {title}
      </div>
      <div className="px-4 pt-1 pb-3">
        <Skeleton className="h-11 rounded-2xl" />
      </div>
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className="flex gap-3 px-4 py-3">
          <Skeleton className="size-11 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-2 pt-1">
            <Skeleton className="h-4 w-2/5" />
            <Skeleton className="h-3.5 w-4/5" />
            <Skeleton className="h-3.5 w-3/5" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** Shown the moment a conversation is tapped. The list already knows its subject. */
export function ThreadReaderSkeleton({
  subject,
  back,
  className,
}: {
  subject?: string
  /** The back button, which has to work before the conversation arrives. */
  back: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn("flex h-full flex-col", className)} aria-busy="true">
      <div className="box-content flex h-14 shrink-0 items-center border-b px-2 pt-safe">{back}</div>
      <div className="flex flex-col gap-5 px-4 py-5">
        {subject === undefined ? (
          <Skeleton className="h-6 w-3/4" />
        ) : (
          <h1 className="text-xl leading-snug font-semibold">{subject || "(no subject)"}</h1>
        )}
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <div className="flex flex-1 flex-col gap-2">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3.5 w-1/2" />
          </div>
        </div>
        <div className="flex flex-col gap-2.5">
          <Skeleton className="h-4" />
          <Skeleton className="h-4 w-11/12" />
          <Skeleton className="h-4 w-4/6" />
        </div>
      </div>
    </div>
  )
}
