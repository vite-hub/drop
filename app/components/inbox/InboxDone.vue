<script setup lang="ts">
import type { InboxItem } from "#shared/inbox"

const {
  item,
  restore = false,
  finish,
} = defineProps<{
  item?: InboxItem
  restore?: boolean
  iconOnly?: boolean
  finish: (item: InboxItem) => Promise<boolean>
}>()

const saving = ref(false)
async function toggle(event: MouseEvent) {
  if (!item || item.recipientName || saving.value) return
  const origin = event.currentTarget instanceof Element ? event.currentTarget.getBoundingClientRect() : null
  saving.value = true
  let saved: boolean
  try {
    saved = await finish(item)
  } finally {
    saving.value = false
  }
  if (!saved || restore || !origin || matchMedia("(prefers-reduced-motion: reduce)").matches) return
  const { left, top, width, height } = origin

  for (let i = 0; i < 24; i++) {
    const bit = document.createElement("span")
    bit.className = "pointer-events-none fixed z-[9999] h-1.5 w-1 rounded-xs"
    bit.style.left = `${left + width / 2}px`
    bit.style.top = `${top + height / 2}px`
    bit.style.background = ["#60a5fa", "#2563eb", "#2dd4bf", "#a78bfa"][i % 4]!
    document.body.append(bit)
    const x = (Math.random() - 0.5) * 140
    const y = 35 + Math.random() * 65
    const animation = bit.animate(
      [
        { transform: "translate(0,0)", easing: "ease-out" },
        { transform: `translate(${x / 2}px, -${y}px) rotate(180deg)`, opacity: 1, offset: 0.45, easing: "ease-in" },
        { transform: `translate(${x}px, 24px) rotate(420deg)`, opacity: 0 },
      ],
      { duration: 550 + Math.random() * 250 },
    )
    animation.onfinish = () => bit.remove()
  }
}
</script>

<template>
  <UiButton
    v-if="item && !item.recipientName"
    class="shrink-0"
    :icon="restore ? 'i-mingcute-back-line' : 'i-mingcute-check-line'"
    :aria-label="restore ? 'Restore' : 'Done'"
    :label="iconOnly ? undefined : restore ? 'Restore' : 'Done'"
    :loading="saving"
    size="xs"
    variant="ghost"
    @click="toggle"
  />
</template>
