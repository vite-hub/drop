<script setup lang="ts">
import { usesCommandKey } from "../../utils/platform"
import { computed, onMounted, reactive } from "vue"
const props = defineProps<{ value: string; size?: string; inverted?: boolean }>()
const keys: Record<string, string> = reactive({
  meta: "Ctrl",
  alt: "Alt",
  shift: "Shift",
  enter: "↵",
  escape: "Esc",
  arrowup: "↑",
  arrowdown: "↓",
})
onMounted(() => {
  if (usesCommandKey()) keys.meta = "⌘"
})
const text = computed(() => keys[props.value.toLowerCase()] ?? props.value)
</script>
<template>
  <kbd
    class="inline-flex min-w-4 items-center justify-center rounded-md px-1 font-sans text-[11px] font-medium uppercase"
    :class="[size === 'sm' ? 'h-5 min-w-5' : 'h-5', inverted ? 'bg-current/15' : 'bg-inverted/7 text-highlighted']"
    >{{ text }}</kbd
  >
</template>
