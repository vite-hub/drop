<script setup lang="ts">
const { groups = SHORTCUT_GROUPS } = defineProps<{ groups?: ShortcutGroup[] }>()
</script>

<template>
  <div class="space-y-4">
    <section v-for="group in groups" :key="group.title">
      <h3 class="mb-1 text-xs font-medium text-muted">{{ group.title }}</h3>
      <ul>
        <li
          v-for="shortcut in group.shortcuts"
          :key="shortcut.label"
          class="flex min-h-8 items-center justify-between gap-4 text-[13px]/4.5"
        >
          <span>{{ shortcut.label }}</span>
          <span class="flex shrink-0 gap-1"><UiKbd v-for="key in shortcut.keys" :key="key" :value="key" /></span>
        </li>
      </ul>
    </section>
  </div>
</template>
