import { useCallback, useEffect, useState } from "react"
import { Alert02Icon, CancelCircleIcon, CheckmarkCircle02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { zodResolver } from "@hookform/resolvers/zod"
import { cn } from "cn"
import { useForm } from "react-hook-form"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { TokenField, TokenInstructions } from "@/components/setup/token-field"
import { tokenFormSchema } from "@/lib/form-schemas"
import type { TokenFormValues } from "@/lib/form-schemas"
import {
  listSetupZones,
  refreshDomainFn,
  setupDomainFn,
} from "@/server/fns/setup"

type Zone = Awaited<ReturnType<typeof listSetupZones>>[number]
type SetupResult = Awaited<ReturnType<typeof setupDomainFn>>

export function DomainsPanel({
  token,
  setToken,
  onConfiguredChange,
}: {
  token: string
  setToken: (t: string) => void
  onConfiguredChange?: (count: number) => void
}) {
  const [zones, setZones] = useState<Zone[] | null>(null)
  const [loading, setLoading] = useState(false)
  const [busyZone, setBusyZone] = useState<string | null>(null)
  const [results, setResults] = useState<Record<string, SetupResult>>({})

  const [initialToken] = useState(token)
  const form = useForm<TokenFormValues>({
    resolver: zodResolver(tokenFormSchema),
    defaultValues: { token },
  })
  const { setError } = form

  const load = useCallback(
    async (value: string) => {
      setLoading(true)
      try {
        setZones(await listSetupZones({ data: { token: value } }))
      } catch (err) {
        setError("token", {
          message: err instanceof Error ? err.message : String(err),
        })
      } finally {
        setLoading(false)
      }
    },
    [setError]
  )

  useEffect(() => {
    if (initialToken) void load(initialToken)
  }, [initialToken, load])

  async function onSubmit(values: TokenFormValues) {
    setToken(values.token)
    await load(values.token)
  }

  async function setUp(zone: Zone, allowExistingMx = false) {
    setBusyZone(zone.id)
    try {
      const res = await setupDomainFn({
        data: { token, zoneId: zone.id, zoneName: zone.name, allowExistingMx },
      })
      setResults((r) => ({ ...r, [zone.id]: res }))
      if (res.ok) {
        toast.success(`${zone.name} is set up`)
        await load(token)
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyZone(null)
    }
  }

  async function refresh(zone: Zone) {
    if (!zone.domainId) return
    setBusyZone(zone.id)
    try {
      const res = await refreshDomainFn({
        data: { token, domainId: zone.domainId },
      })
      if (res.sendingStatus !== "ready")
        toast("Sending DNS is still propagating")
      await load(token)
    } catch (err) {
      toast.error(err instanceof Error ? err.message : String(err))
    } finally {
      setBusyZone(null)
    }
  }

  const configuredCount = zones?.filter((z) => z.domainId).length ?? 0
  useEffect(() => {
    onConfiguredChange?.(configuredCount)
  }, [configuredCount, onConfiguredChange])

  return (
    <div className="flex flex-col gap-4">
      {zones === null ? (
        <form
          className="flex flex-col gap-4"
          noValidate
          onSubmit={form.handleSubmit(onSubmit)}
        >
          <TokenInstructions />
          <TokenField control={form.control} />
          <Button type="submit" className="self-end" disabled={loading}>
            {loading && <Spinner data-icon="inline-start" />}
            Load domains
          </Button>
        </form>
      ) : zones.length === 0 ? (
        <Alert>
          <AlertTitle>No domains found</AlertTitle>
          <AlertDescription>
            Add a domain to your Cloudflare account first, then come back and
            reload.
          </AlertDescription>
        </Alert>
      ) : (
        <ul className="flex flex-col divide-y rounded-2xl border">
          {zones.map((zone) => {
            const result = results[zone.id]
            const busy = busyZone === zone.id
            const mxConflict = result?.steps.find(
              (s) => s.step === "mx" && !s.ok
            )
            return (
              <li key={zone.id} className="flex flex-col gap-3 p-3">
                <div className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {zone.name}
                  </span>
                  {zone.domainId ? (
                    <>
                      <Badge
                        variant={
                          zone.sendingStatus === "ready"
                            ? "secondary"
                            : "outline"
                        }
                      >
                        {zone.sendingStatus === "ready"
                          ? "Ready"
                          : "Sending pending"}
                      </Badge>
                      {zone.sendingStatus !== "ready" && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy}
                          onClick={() => refresh(zone)}
                        >
                          {busy && <Spinner data-icon="inline-start" />}
                          Check
                        </Button>
                      )}
                    </>
                  ) : (
                    <Button
                      size="sm"
                      disabled={busy || busyZone !== null}
                      onClick={() => setUp(zone)}
                    >
                      {busy && <Spinner data-icon="inline-start" />}
                      Set up
                    </Button>
                  )}
                </div>
                {result && <StepList steps={result.steps} />}
                {mxConflict && (
                  <Button
                    size="sm"
                    variant="destructive"
                    className="self-start"
                    disabled={busy}
                    onClick={() => setUp(zone, true)}
                  >
                    Replace existing mail setup
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

function StepList({ steps }: { steps: SetupResult["steps"] }) {
  return (
    <ul className="flex flex-col gap-1 text-xs">
      {steps.map((s) => (
        <li key={s.step} className="flex items-start gap-2">
          {!s.ok ? (
            <HugeiconsIcon icon={CancelCircleIcon} strokeWidth={2}
              className="mt-0.5 size-3.5 shrink-0 text-destructive"
            />
          ) : s.warning ? (
            <HugeiconsIcon icon={Alert02Icon} strokeWidth={2}
              className="mt-0.5 size-3.5 shrink-0 text-amber-500"
            />
          ) : (
            <HugeiconsIcon icon={CheckmarkCircle02Icon} strokeWidth={2}
              className="mt-0.5 size-3.5 shrink-0 text-primary"
            />
          )}
          <span className={cn(!s.ok && "text-destructive")}>{s.detail}</span>
        </li>
      ))}
    </ul>
  )
}
