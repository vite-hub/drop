<script setup lang="ts">
import type { ConnectProblem } from "../lib/page"

defineProps<{ problem?: ConnectProblem; detail?: string; host: string }>()
</script>

<template>
  <p v-if="problem" class="flex gap-2 text-sm wrap-anywhere text-error" role="alert" data-testid="connect-problem">
    <Icon name="i-mingcute-warning-line" class="mt-0.5 size-4 shrink-0" />
    <span v-if="problem === 'permission'">
      Browser blocked access to <span class="font-mono">{{ host }}</span>. Try again and choose Allow.
    </span>
    <span v-else-if="problem === 'closed'">
      Drop window closed before connecting. Click Connect and choose Allow in Drop.
    </span>
    <span v-else-if="problem === 'denied'"> Still disconnected. Click Connect and choose Allow in Drop. </span>
    <span v-else-if="problem === 'open'"> Close the open Drop sign-in window, then click Connect again. </span>
    <span v-else>Couldn't connect: {{ detail }}</span>
  </p>
</template>
