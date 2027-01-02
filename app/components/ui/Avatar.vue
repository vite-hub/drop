<script setup lang="ts">
import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/vue/avatar"
import { computed } from "vue"
import { twMerge } from "tailwind-merge"
const props = withDefaults(
  defineProps<{
    src?: string | null
    alt?: string
    icon?: string
    size?: "3xs" | "2xs" | "xs" | "sm" | "md" | "lg"
    class?: string
  }>(),
  { size: "md" },
)
const oneInitial = computed(() => props.size === "3xs" || props.size === "2xs")
const initials = computed(() =>
  props.alt
    ?.trim()
    .split(/\s+/)
    .filter((_, i, a) => !i || (!oneInitial.value && i === a.length - 1))
    .map((s) => s[0])
    .join("")
    .toUpperCase(),
)
const sizes = {
  "3xs": "size-4 text-2xs",
  "2xs": "size-5 text-2xs",
  xs: "size-6 text-xs",
  sm: "size-7 text-xs",
  md: "size-8 text-sm",
  lg: "size-9 text-sm",
}
</script>
<template>
  <Avatar
    :class="
      twMerge(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-elevated align-middle font-medium text-toned select-none',
        sizes[size],
        props.class,
      )
    "
  >
    <AvatarImage v-if="src" class="size-full object-cover" :src="src" :alt="alt ?? ''" />
    <AvatarFallback><Icon v-if="icon" :name="icon" /><template v-else>{{ initials }}</template></AvatarFallback>
  </Avatar>
</template>
