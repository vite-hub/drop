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
    <span v-else-if="problem === 'closed'"> Sign-in window closed. Click Connect and choose Allow. </span>
    <span v-else-if="problem === 'denied'"> Connection canceled. Click Connect and choose Allow. </span>
    <span v-else-if="problem === 'open'"> Close the open sign-in window, then click Connect again. </span>
    <span v-else>Couldn't connect: {{ detail }}</span>
  </p>
</template>
