import { DesktopIcon, MoonIcon, SunIcon } from "@phosphor-icons/react"
import { Button } from "@/components/ui/button"
import { FieldLabel } from "@/components/ui/field"
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group"
import { setTheme, useTheme, type Theme } from "@/lib/theme"

/** One tap between light and dark. "System" lives in settings. */
export function ThemeToggle() {
  const { resolved } = useTheme()
  const next = resolved === "dark" ? "light" : "dark"
  return (
    <Button
      variant="ghost"
      size="icon-lg"
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      onClick={() => setTheme(next)}
    >
      {/* CSS picks the icon, so it is right before hydration too. */}
      <MoonIcon className="dark:hidden" />
      <SunIcon className="hidden dark:block" />
    </Button>
  )
}

const OPTIONS = [
  { value: "light", label: "Light", icon: SunIcon },
  { value: "dark", label: "Dark", icon: MoonIcon },
  { value: "system", label: "System", icon: DesktopIcon },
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
          className="w-full cursor-pointer items-center gap-2 rounded-md border px-3 py-2.5 font-normal has-data-checked:border-primary"
        >
          <o.icon className="size-4 text-muted-foreground" />
          <span className="flex-1">{o.label}</span>
          <RadioGroupItem value={o.value} />
        </FieldLabel>
      ))}
    </RadioGroup>
  )
}
