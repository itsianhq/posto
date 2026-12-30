import { useRef, useState } from "react"
import { useAsyncOptions } from "@ui-sdk/react/async-options"
import { cn } from "cn"
import {
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  useComboboxAnchor,
} from "@/components/ui/combobox"
import { searchContacts } from "@/server/fns/compose"

export type Recipient = { name: string; address: string }

type Suggestion = { value: string; label: string; name: string }

const EMAIL = /^[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[^\s@<>()[\],;:"]+$/
const ENTRY = /(?:"?([^"<>,;]*?)"?\s*<([^<>\s]+)>)|([^\s<>,;]+@[^\s<>,;]+)/g

export function parseRecipients(text: string): {
  found: Recipient[]
  rest: string
} {
  const found: Recipient[] = []
  const rest = text.replace(
    ENTRY,
    (
      _m,
      name: string | undefined,
      bracketed: string | undefined,
      bare: string | undefined
    ) => {
      found.push({
        name: (name ?? "").trim(),
        address: (bracketed ?? bare ?? "").toLowerCase(),
      })
      return ""
    }
  )
  return { found, rest: rest.replace(/^[\s,;]+|[\s,;]+$/g, "") }
}

export function isValidEmail(address: string) {
  return EMAIL.test(address)
}

export function RecipientInput({
  label,
  value,
  onChange,
  autoFocus,
}: {
  label: string
  value: Recipient[]
  onChange: (next: Recipient[]) => void
  autoFocus?: boolean
}) {
  const anchor = useComboboxAnchor()
  const [query, setQuery] = useState("")
  const known = useRef(new Map<string, string>())
  for (const r of value) if (r.name) known.current.set(r.address, r.name)

  const suggestions = useAsyncOptions<Suggestion>(
    async (q) => {
      const rows = await searchContacts({ data: { q } })
      return rows.map((c) => {
        if (c.name) known.current.set(c.address, c.name)
        return {
          value: c.address,
          label: c.name ? `${c.name} <${c.address}>` : c.address,
          name: c.name,
        }
      })
    },
    { debounce: 150, minLength: 1 }
  )

  function add(list: Recipient[]) {
    const have = new Set(value.map((r) => r.address))
    const next = [...value]
    for (const r of list) {
      if (!r.address || have.has(r.address)) continue
      have.add(r.address)
      next.push({
        name: r.name || known.current.get(r.address) || "",
        address: r.address,
      })
    }
    if (next.length !== value.length) onChange(next)
  }

  function commit(text: string, keepTail: boolean) {
    const tail = keepTail ? (text.match(/[^,;\s]*$/)?.[0] ?? "") : ""
    const head = keepTail ? text.slice(0, text.length - tail.length) : text
    const { found, rest } = parseRecipients(head)
    if (found.length) add(found)
    const leftover = [rest, tail].filter(Boolean).join(" ").trim()
    if (!keepTail && leftover) {
      add([{ name: "", address: leftover.toLowerCase() }])
      return ""
    }
    return leftover
  }

  const hasSuggestions =
    Array.isArray(suggestions.items) && suggestions.items.length > 0

  const labelFor = (address: string) => {
    const name = known.current.get(address)
    return name ? `${name}` : address
  }

  return (
    <div className="flex min-w-0 flex-1 items-start gap-2">
      <span className="w-10 shrink-0 pt-1.5 text-xs text-muted-foreground max-md:w-14 max-md:pt-3 max-md:text-sm">
        {label}
      </span>
      <Combobox
        multiple
        allowCustomValue
        filter={false}
        items={suggestions.items}
        status={suggestions.status}
        value={value.map((r) => r.address)}
        itemToLabel={(v: string) => labelFor(v)}
        onValueChange={(next: string[]) => {
          const set = new Set(next.map((v) => v.toLowerCase()))
          const kept = value.filter((r) => set.has(r.address))
          const added = next
            .map((v) => v.toLowerCase())
            .filter((v) => !value.some((r) => r.address === v))
            .flatMap((v) => {
              const parsed = parseRecipients(v).found
              return parsed.length ? parsed : [{ name: "", address: v }]
            })
          const merged = [...kept]
          for (const r of added) {
            if (!merged.some((m) => m.address === r.address)) {
              merged.push({
                name: r.name || known.current.get(r.address) || "",
                address: r.address,
              })
            }
          }
          onChange(merged)
          setQuery("")
        }}
        query={query}
        onQueryChange={(q, details) => {
          if (details.reason === "item-press") {
            setQuery("")
            return
          }
          // Closing the list asks to restore the text; keep what was typed instead.
          if (details.reason !== "input-change") return
          if (/[,;]|\s$/.test(q) && q.includes("@")) {
            const left = commit(q, !/[,;\s]$/.test(q))
            setQuery(left)
            suggestions.setQuery(left)
            return
          }
          setQuery(q)
          if (!details.composing) suggestions.setQuery(q)
        }}
      >
        <ComboboxChips
          ref={anchor}
          className="min-h-8 flex-1 border-none bg-transparent px-0 shadow-none has-data-[slot=combobox-chip]:px-0 focus-within:ring-0 dark:bg-transparent"
        >
          <ComboboxValue>
            {(addresses: string[]) =>
              addresses.map((address) => (
                <ComboboxChip
                  key={address}
                  value={address}
                  title={address}
                  className={cn(
                    !isValidEmail(address) &&
                      "bg-destructive/10 text-destructive"
                  )}
                >
                  {labelFor(address)}
                </ComboboxChip>
              ))
            }
          </ComboboxValue>
          <ComboboxChipsInput
            aria-label={`${label} recipients`}
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            autoFocus={autoFocus}
            onBlur={() => {
              if (query.trim()) setQuery(commit(query, false))
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData("text")
              if (text.includes("@") && /[,;\n]/.test(text)) {
                e.preventDefault()
                setQuery(commit(`${query}${text}`, false))
              }
            }}
          />
        </ComboboxChips>
        {hasSuggestions && query.trim() && (
          <ComboboxContent anchor={anchor}>
            <ComboboxList>
              {(item: Suggestion) => (
                <ComboboxItem
                  key={item.value}
                  value={item.value}
                  label={item.label}
                >
                  <span className="flex min-w-0 flex-col">
                    {item.name && <span className="truncate">{item.name}</span>}
                    <span
                      className={cn(
                        "truncate",
                        item.name && "text-muted-foreground"
                      )}
                    >
                      {item.value}
                    </span>
                  </span>
                </ComboboxItem>
              )}
            </ComboboxList>
          </ComboboxContent>
        )}
      </Combobox>
    </div>
  )
}
