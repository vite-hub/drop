<script setup lang="ts">
const { count = 0, folder = false } = defineProps<{ count?: number; folder?: boolean }>()

const end = [
  "You found the bottom.",
  "Bottom of the stack. Nice landing.",
  "That’s the last card on the table.",
  "You made it to the edge.",
  "Last stop. Take a breather.",
  "Even this list has an ending.",
  "A fine place to pause.",
  "That’s the fence. Good place to lean.",
  "The list runs out here. Nicely done.",
  "You made it to the credits.",
  "Nothing hiding below this.",
  "The scroll bar can rest now.",
  "You reached the last page.",
  "That’s a lap.",
  "End of file. Take five.",
]
const zero = [
  "Nothing needs you right now.",
  "Zero and zero. Go touch some grass.",
  "Not a single dot left.",
  "Radio silence, the good kind.",
  "Quick, take a screenshot.",
  "Go see what the sky looks like.",
  "You can close this tab with a clear conscience.",
  "All clear. How’s that coffee?",
  "Your future self says thanks.",
  "You outran the queue.",
  "The inbox is empty. The day is yours.",
  "Time for a victory lap around the block.",
  "A rare sight. Enjoy it.",
  "Even the notifications are asleep.",
  "That’s everything. Nicely done.",
]
const message = useState<string>(count ? "inbox-end-message" : "inbox-zero-message")
onMounted(() => {
  const lines = (count ? end : zero).filter((line) => line !== message.value)
  message.value = lines[Math.floor(Math.random() * lines.length)]!
})
</script>

<template>
  <div class="m-auto flex max-w-sm flex-col items-center gap-2 px-6 py-12 text-center text-balance">
    <Icon :name="count ? 'i-mingcute-flag-1-line' : 'i-mingcute-sun-line'" class="mb-1 size-7 text-muted" />
    <div role="status">
      <h2 class="text-lg font-medium text-highlighted">{{ count ? message : "Inbox zero" }}</h2>
      <p class="mt-1 text-sm text-muted tabular-nums">
        <template v-if="count">
          End of list · {{ count }} {{ count === 1 ? "item" : "items" }} in {{ folder ? "this folder" : "Inbox" }}
        </template>
        <template v-else>{{ message }}</template>
      </p>
    </div>
    <slot />
  </div>
</template>
