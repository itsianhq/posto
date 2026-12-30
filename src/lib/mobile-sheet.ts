/**
 * Popups open as bottom sheets on phones. The SDK moves the sheet and handles the swipe,
 * so this only gives it a surface and turns the popover's own animation off.
 */
export const sheetSurface =
  "data-[presentation=sheet]:max-h-(--available-height) data-[presentation=sheet]:w-full data-[presentation=sheet]:max-w-none data-[presentation=sheet]:animate-none! data-[presentation=sheet]:rounded-t-3xl data-[presentation=sheet]:rounded-b-none data-[presentation=sheet]:pb-[max(0.75rem,env(safe-area-inset-bottom))] data-[presentation=sheet]:before:mx-auto data-[presentation=sheet]:before:mt-1 data-[presentation=sheet]:before:mb-2 data-[presentation=sheet]:before:block data-[presentation=sheet]:before:h-1 data-[presentation=sheet]:before:w-9 data-[presentation=sheet]:before:shrink-0 data-[presentation=sheet]:before:rounded-full data-[presentation=sheet]:before:bg-foreground/15"
