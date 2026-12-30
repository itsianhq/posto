import { useCallback, useEffect, useState } from "react"
import { Cancel01Icon, Notification02Icon, Share03Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Button } from "@/components/ui/button"
import { Field, FieldContent, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Spinner } from "@/components/ui/spinner"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { currentEndpoint, disablePush, enablePush, getPushState, isInstalled, type PushState } from "@/lib/push"
import { sendTestPush } from "@/server/fns/push"

function usePush() {
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    getPushState().then(setState, () => setState("unsupported"))
  }, [])

  const toggle = useCallback(async (on: boolean) => {
    setBusy(true)
    try {
      if (on) {
        const next = await enablePush()
        setState(next)
        if (next === "on") toast.success("Notifications are on for this device")
        if (next === "blocked") toast.error("Notifications are blocked for Posto on this device")
      } else {
        await disablePush()
        setState("off")
      }
    } catch (err) {
      toast.error("Couldn't change notifications", { description: err instanceof Error ? err.message : String(err) })
      setState(await getPushState())
    } finally {
      setBusy(false)
    }
  }, [])

  return { state, busy, toggle }
}

const HINT: Record<PushState, string> = {
  on: "New mail and conversations assigned to you show up here, even when Posto is closed.",
  off: "Get new mail and conversations assigned to you, even when Posto is closed.",
  blocked: "Notifications are blocked. Allow them for Posto in your device or browser settings, then reload.",
  unsupported: "This browser doesn't support notifications.",
  "needs-install": "On iPhone and iPad, Posto has to be on your Home Screen first.",
}

export function NotificationSettings() {
  const { state, busy, toggle } = usePush()
  const [testing, setTesting] = useState(false)

  async function test() {
    setTesting(true)
    try {
      const endpoint = await currentEndpoint()
      if (!endpoint) throw new Error("This device isn't subscribed any more. Turn notifications off and on again.")
      await sendTestPush({ data: { endpoint } })
      toast.success("Test sent")
    } catch (err) {
      toast.error("Couldn't send a test", { description: err instanceof Error ? err.message : String(err) })
    } finally {
      setTesting(false)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <Field orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="push">Notify me on this device</FieldLabel>
          <FieldDescription>{HINT[state ?? "off"]}</FieldDescription>
        </FieldContent>
        <Switch
          id="push"
          checked={state === "on"}
          disabled={busy || (state !== "on" && state !== "off")}
          onCheckedChange={(on) => void toggle(on)}
        />
      </Field>
      {state === "needs-install" && (
        <ol className="list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
          <li>
            In Safari, tap Share <HugeiconsIcon icon={Share03Icon} strokeWidth={2} className="inline size-3.5 align-text-bottom" aria-hidden />, then “Add to Home Screen”.
          </li>
          <li>Open Posto from the new icon and sign in.</li>
          <li>Turn on notifications when Posto asks.</li>
        </ol>
      )}
      {state === "on" && (
        <Button variant="outline" size="sm" className="self-start" disabled={testing} onClick={() => void test()}>
          {testing && <Spinner data-icon="inline-start" />}
          Send a test
        </Button>
      )}
    </div>
  )
}

const DISMISSED_KEY = "posto-push-dismissed"

/** Offers notifications once Posto runs from the Home Screen. Browser tabs use settings. */
export function NotificationsPrompt() {
  const { state, busy, toggle } = usePush()
  const [dismissed, setDismissed] = useState(true)

  useEffect(() => {
    try {
      setDismissed(!isInstalled() || localStorage.getItem(DISMISSED_KEY) !== null)
    } catch {
      setDismissed(!isInstalled())
    }
  }, [])

  if (dismissed || state !== "off") return null

  return (
    <div role="region" aria-label="Notifications" className="flex shrink-0 items-center gap-2 border-b bg-primary/10 px-3 py-2 text-xs">
      <HugeiconsIcon icon={Notification02Icon} strokeWidth={2} className="size-4 shrink-0 text-primary" />
      <span className="min-w-0 flex-1">Get notified when new mail arrives.</span>
      <Button size="sm" disabled={busy} onClick={() => void toggle(true)}>
        Turn on
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Not now"
        onClick={() => {
          setDismissed(true)
          try {
            localStorage.setItem(DISMISSED_KEY, "1")
          } catch {
            // storage blocked: it comes back next time
          }
        }}
      >
        <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
      </Button>
    </div>
  )
}
