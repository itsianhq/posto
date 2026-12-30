import { ComputerIcon, Moon02Icon, Sun03Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { FieldLabel } from "@/components/ui/field"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { setTheme, useTheme, type Theme } from "@/lib/theme"

const OPTIONS = [
  { value: "light", label: "Light", icon: Sun03Icon },
  { value: "dark", label: "Dark", icon: Moon02Icon },
  { value: "system", label: "System", icon: ComputerIcon },
] as const

export function ThemePicker() {
  const { theme } = useTheme()
  return (
    <RadioGroup
      aria-label="Theme"
      value={theme}
      onValueChange={(value) => setTheme(value as Theme)}
      className="grid-cols-3 gap-2"
    >
      {OPTIONS.map((o) => (
        <FieldLabel
          key={o.value}
          className="w-full cursor-pointer items-center gap-2 rounded-2xl border px-3 py-2.5 font-normal max-md:flex-col max-md:py-3.5 has-data-checked:border-primary"
        >
          <HugeiconsIcon icon={o.icon} strokeWidth={2} className="size-4 text-muted-foreground max-md:size-6" />
          <span className="flex-1 max-md:flex-none">{o.label}</span>
          <RadioGroupItem value={o.value} className="max-md:sr-only" />
        </FieldLabel>
      ))}
    </RadioGroup>
  )
}
