<script setup lang="ts">
const state = useShortcutsOpen()
const host = useShortcutsHost()
const open = computed(() => state.value && !host.value)

const panel = useTemplateRef<HTMLElement>("panel")
let returnFocus: HTMLElement | null = null
watch(
  open,
  async (now) => {
    if (now) {
      returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
      await nextTick()
      panel.value?.focus({ preventScroll: true })
    } else if (panel.value?.contains(document.activeElement)) returnFocus?.focus({ preventScroll: true })
  },
  { immediate: true },
)
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition-[opacity,translate,scale] duration-200 ease-(--ease-out)"
      enter-from-class="opacity-0 translate-y-2 scale-97 motion-reduce:translate-y-0 motion-reduce:scale-100"
      leave-active-class="transition-[opacity,translate,scale] duration-150 ease-(--ease-out)"
      leave-to-class="opacity-0 translate-y-2 scale-97 motion-reduce:translate-y-0 motion-reduce:scale-100"
    >
      <section
        v-if="open"
        ref="panel"
        aria-labelledby="shortcuts-title"
        class="fixed right-4 bottom-4 z-50 flex max-h-[calc(100dvh-2rem)] w-[min(28rem,calc(100vw-2rem))] origin-bottom-right flex-col rounded-lg bg-default shadow-lg ring ring-muted outline-none"
        role="dialog"
        tabindex="-1"
      >
        <header class="flex items-start gap-3 pt-3 pr-3 pl-5">
          <div class="min-w-0 flex-1 pt-1">
            <h2 id="shortcuts-title" class="text-sm font-medium text-highlighted">Keyboard shortcuts</h2>
            <p class="mt-0.5 text-xs text-muted">Press <UiKbd value="?" /> to open this again, Esc to close it.</p>
          </div>
          <UiButton aria-label="Close" icon="i-mingcute-close-line" size="sm" variant="ghost" @click="state = false" />
        </header>
        <ShortcutList class="overflow-y-auto px-5 pt-3 pb-5" />
      </section>
    </Transition>
  </Teleport>
</template>
