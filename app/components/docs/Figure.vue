<script setup lang="ts">
import shots from "#shared/shots.json"

const props = defineProps<{ name?: string; src?: string; alt?: string; width?: number; height?: number }>()
const shot = computed(() => shots.find((entry) => entry.name === props.name))
const figure = computed(() => ({
  src:
    props.src ??
    (shot.value ? `/shots/${shot.value.name}.${shot.value.formats.includes("webp") ? "webp" : "png"}` : undefined),
  alt: props.alt ?? shot.value?.alt,
  width: props.width ?? shot.value?.width,
  height: props.height ?? shot.value?.height,
}))
</script>

<template>
  <figure class="not-prose my-5 overflow-hidden rounded-xl border border-default bg-muted">
    <img
      v-if="figure.src"
      :src="figure.src"
      :alt="figure.alt"
      :width="figure.width"
      :height="figure.height"
      loading="lazy"
      decoding="async"
      class="block h-auto w-full"
    />
    <div v-else class="p-3 sm:p-6">
      <slot />
    </div>
  </figure>
</template>
