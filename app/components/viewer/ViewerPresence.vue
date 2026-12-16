<script setup lang="ts">
import type { PresencePerson } from "~/composables/usePresence"

defineProps<{ people: PresencePerson[] }>()
</script>

<template>
  <span aria-hidden="true" class="flex shrink-0 items-center gap-0.5">
    <span v-for="person in people.slice(0, 3)" :key="person.id" class="relative flex">
      <UiAvatar :alt="person.name" size="2xs" :src="person.image" />
      <ViewerTyping v-if="person.typing" class="absolute inset-0" />
    </span>
    <span v-if="people.length > 3" class="pl-0.5 tabular-nums">+{{ people.length - 3 }}</span>
  </span>
</template>
