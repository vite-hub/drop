<script setup lang="ts">
import type { ConnectProblem } from "../lib/page"

defineProps<{ problem?: ConnectProblem; detail?: string; host: string }>()
</script>

<template>
  <p v-if="problem" class="flex gap-2 text-sm wrap-anywhere text-error" role="alert" data-testid="connect-problem">
    <Icon name="i-mingcute-warning-line" class="mt-0.5 size-4 shrink-0" />
    <span v-if="problem === 'permission'">
      Your browser blocked access to <span class="font-mono">{{ host }}</span>. Try again and choose Allow in your
      browser.
    </span>
    <span v-else-if="problem === 'closed'">
      The Drop window closed before you connected. Press Connect again and choose Allow in Drop.
    </span>
    <span v-else-if="problem === 'denied'">
      Your account is still disconnected. Press Connect again and choose Allow in Drop.
    </span>
    <span v-else-if="problem === 'open'">
      A Drop sign-in window is still open. Close it, then press Connect again.
    </span>
    <span v-else>Couldn't connect: {{ detail }}</span>
  </p>
</template>
