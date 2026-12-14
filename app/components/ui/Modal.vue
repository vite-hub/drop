<script setup lang="ts">
import {
  DialogRoot,
  DialogTrigger,
  DialogPortal,
  DialogContent,
  DialogOverlay,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "reka-ui"
import { twMerge } from "tailwind-merge"
import type { FocusEvents } from "~/utils/controls"
const open = defineModel<boolean>("open", { default: true })
const props = defineProps<{
  title: string
  description?: string
  fullscreen?: boolean
  persistent?: boolean
  content?: FocusEvents
  ui?: { overlay?: string; content?: string }
}>()
function focusDialog(event: Event) {
  props.content?.onOpenAutoFocus?.(event)
  if (event.defaultPrevented || !(event.target instanceof HTMLElement)) return
  const target = event.target.querySelector<HTMLElement>("[autofocus]")
  if (!target) return
  event.preventDefault()
  target.focus({ preventScroll: true })
}
</script>
<template>
  <DialogRoot v-model:open="open">
    <DialogTrigger v-if="$slots.default" as-child><slot /></DialogTrigger>
    <DialogPortal>
      <DialogOverlay :class="twMerge('fixed inset-0 z-50 bg-elevated/75', ui?.overlay)" />
      <DialogContent
        @escape-key-down="persistent && $event.preventDefault()"
        @interact-outside="persistent && $event.preventDefault()"
        @open-auto-focus="focusDialog"
        @close-auto-focus="content?.onCloseAutoFocus?.($event)"
        :class="
          twMerge(
            'fixed z-50 flex flex-col divide-y divide-default bg-default text-default shadow-xl ring ring-default outline-none',
            fullscreen
              ? 'inset-0'
              : 'top-1/2 left-1/2 max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-lg',
            ui?.content,
          )
        "
      >
        <div class="flex items-start gap-2 p-4 sm:px-6" :class="{ 'sr-only': $slots.content }">
          <div class="flex-1">
            <DialogTitle class="font-semibold text-highlighted">{{ title }}</DialogTitle>
            <DialogDescription :class="description ? 'mt-1 text-sm text-muted' : 'sr-only'">{{
              description || title
            }}</DialogDescription>
          </div>
          <DialogClose v-if="!$slots.content && !persistent" as-child
            ><UiButton aria-label="Close" icon="i-mingcute-close-line" size="sm" variant="ghost"
          /></DialogClose>
        </div>
        <slot name="content">
          <div v-if="$slots.body" class="overflow-y-auto p-4 sm:p-6"><slot name="body" /></div>
          <div v-if="$slots.footer" class="flex items-center gap-1.5 p-4 sm:px-6"><slot name="footer" /></div>
        </slot> </DialogContent></DialogPortal
  ></DialogRoot>
</template>
