<script setup lang="ts">
import {
  TooltipProvider,
  ToastProvider,
  ToastRoot,
  ToastTitle,
  ToastDescription,
  ToastClose,
  ToastViewport,
} from "reka-ui"
const { notices, remove } = useToast()
const dialogs = provideDialogs()
const { docked } = useCommentsRecovery()
</script>
<template>
  <TooltipProvider :delay-duration="350">
    <slot />
    <component
      :is="dialog.component"
      v-for="dialog in dialogs"
      :key="dialog.key"
      v-bind="dialog.props"
      @close="dialog.close"
    />
    <ToastProvider>
      <ToastRoot
        v-for="note in notices"
        :key="note.id"
        :duration="note.duration === 0 ? Infinity : note.duration"
        class="pointer-events-auto flex items-start gap-2 rounded-xl bg-default p-3 text-sm shadow-lg ring ring-default"
        @update:open="!$event && remove(note.id)"
      >
        <Icon
          v-if="note.icon"
          :name="note.icon"
          class="mt-0.5 size-4 shrink-0"
          :class="note.color === 'error' ? 'text-error' : 'text-muted'"
        />
        <div class="min-w-0 flex-1">
          <ToastTitle class="font-medium">{{ note.title }}</ToastTitle
          ><ToastDescription v-if="note.description" class="break-words text-muted">{{
            note.description
          }}</ToastDescription>
        </div>
        <UiButton
          v-for="action in note.actions"
          :key="action.label"
          size="xs"
          :label="action.label"
          @click="
            action.onClick();
            remove(note.id)
          "
        />
        <ToastClose as-child
          ><UiButton aria-label="Close" icon="i-mingcute-close-line" size="xs" variant="ghost"
        /></ToastClose>
      </ToastRoot>
      <ToastViewport
        :class="docked || notices.some((note) => note.position === 'top') ? 'top-4' : 'bottom-4'"
        class="pointer-events-none fixed left-1/2 z-[100] flex w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-2 outline-none"
      />
    </ToastProvider>
  </TooltipProvider>
</template>
