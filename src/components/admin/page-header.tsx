export function PageHeader({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: React.ReactNode
}) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold max-md:text-2xl max-md:font-bold max-md:tracking-tight">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {action && <div className="max-md:w-full max-md:*:w-full">{action}</div>}
    </div>
  )
}

export function errorText(err: unknown) {
  return err instanceof Error ? err.message : String(err)
}
