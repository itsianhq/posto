import { LinkSquare02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Controller } from "react-hook-form"
import type { Control } from "react-hook-form"
import { Button } from "@/components/ui/button"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import type { TokenFormValues } from "@/lib/form-schemas"

const TEMPLATE_KEYS = [
  { key: "account_settings", type: "read" },
  { key: "workers_scripts", type: "read" },
  { key: "queues", type: "edit" },
  { key: "zone", type: "read" },
  { key: "zone_settings", type: "edit" },
  { key: "dns", type: "edit" },
]

export const TOKEN_TEMPLATE_URL = `https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=${encodeURIComponent(
  JSON.stringify(TEMPLATE_KEYS)
)}&accountId=*&zoneId=all&name=${encodeURIComponent("Posto setup")}`

const PERMISSIONS: Array<
  [scope: string, name: string, level: string, prefilled: boolean]
> = [
  ["Account", "Account Settings", "Read", true],
  ["Account", "Workers Scripts", "Read", true],
  ["Account", "Queues", "Edit", true],
  ["Account", "Email Sending", "Edit", false],
  ["Zone", "Zone", "Read", true],
  ["Zone", "Zone Settings", "Edit", true],
  ["Zone", "DNS", "Edit", true],
  ["Zone", "Email Routing Rules", "Edit", false],
]

export function TokenInstructions() {
  return (
    <div className="flex flex-col gap-3 text-xs/relaxed">
      <ol className="flex list-decimal flex-col gap-1.5 pl-4 text-muted-foreground">
        <li>
          Open the pre-filled token page in your Cloudflare dashboard.
          <Button
            variant="link"
            className="h-auto px-1"
            render={
              <a href={TOKEN_TEMPLATE_URL} target="_blank" rel="noreferrer" />
            }
          >
            Create token
            <HugeiconsIcon icon={LinkSquare02Icon} strokeWidth={2} data-icon="inline-end" />
          </Button>
        </li>
        <li>
          Add the two permissions Cloudflare can't pre-fill:{" "}
          <b className="text-foreground">Account · Email Sending · Edit</b> and{" "}
          <b className="text-foreground">Zone · Email Routing Rules · Edit</b>.
        </li>
        <li>
          Create the token and paste it below. Posto uses it during setup only
          and never stores it.
        </li>
      </ol>
      <details className="rounded-xl border px-3 py-2">
        <summary className="cursor-pointer text-muted-foreground">
          All permissions the token needs
        </summary>
        <ul className="mt-2 grid gap-1">
          {PERMISSIONS.map(([scope, name, level, prefilled]) => (
            <li key={`${scope}-${name}`} className="flex justify-between gap-4">
              <span>
                {scope} · {name} · {level}
              </span>
              <span className="text-muted-foreground">
                {prefilled ? "pre-filled" : "add manually"}
              </span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}

export function TokenField({ control }: { control: Control<TokenFormValues> }) {
  return (
    <Controller
      name="token"
      control={control}
      render={({ field, fieldState }) => (
        <Field data-invalid={fieldState.invalid}>
          <FieldLabel htmlFor="cf-token">Cloudflare API token</FieldLabel>
          <Input
            {...field}
            id="cf-token"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="Paste your token"
            aria-invalid={fieldState.invalid}
          />
          {fieldState.invalid ? (
            <FieldError errors={[fieldState.error]} />
          ) : (
            <FieldDescription>Kept in this browser tab only.</FieldDescription>
          )}
        </Field>
      )}
    />
  )
}
