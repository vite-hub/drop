import type { DropdownMenuContentProps } from "reka-ui"
import type { RouteLocationRaw } from "vue-router"

export type FormSubmitEvent<T> = { data: T }
export type TabsItem = { label: string; icon?: string; value: string }
export type FocusEvents = { onOpenAutoFocus?: (event: Event) => void; onCloseAutoFocus?: (event: Event) => void }
export type DropdownMenuProps = { content?: DropdownMenuContentProps & FocusEvents }
export interface CommandPaletteItem {
  id?: string
  label?: string
  description?: string
  suffix?: string
  icon?: string
  kbds?: string[]
  to?: RouteLocationRaw
  target?: string
  active?: boolean
  disabled?: boolean
  onSelect?: (event: Event) => unknown
}
export interface DropdownMenuItem extends CommandPaletteItem {
  type?: "label" | "checkbox" | "separator"
  slot?: string
  usageControl?: string
  loading?: boolean
  run?: () => unknown
  action?: string
  ui?: Record<string, string>
  checked?: boolean
  color?: string
  value?: string
  children?: DropdownMenuItem[] | DropdownMenuItem[][]
}
export interface CommandPaletteGroup<T> {
  id: string
  label?: string
  ignoreFilter?: boolean
  items: T[]
}
export const floatingPanel = "z-50 rounded-lg bg-default text-default shadow-lg ring ring-default outline-none"
/** A row in a menu, select or palette. The highlighted one is where Enter goes, so it looks the same in all three. */
export const menuRow =
  "flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm text-default outline-none data-highlighted:bg-elevated data-disabled:pointer-events-none data-disabled:opacity-50"
