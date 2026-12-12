<script setup lang="ts">
import type { RouteLocationRaw } from "vue-router"
const open = defineModel<boolean>("open", { default: true })
defineProps<{
  title: string
  description: string
  icon: string
  color: string
  close?: boolean
  actions: {
    label: string
    color: string
    size: "sm"
    variant: "outline"
    to?: RouteLocationRaw
    loading?: boolean
    onClick?: () => void
  }[]
}>()
</script>
<template>
  <div v-if="open" role="alert" class="flex items-center gap-3 bg-muted p-3 text-sm">
    <Icon :name="icon" class="size-5 shrink-0" :class="{ 'text-error': color === 'error' }" />
    <div class="flex-1">
      <p class="font-medium">{{ title }}</p>
      <p class="text-muted">{{ description }}</p>
    </div>
    <UiButton v-for="action in actions" :key="action.label" v-bind="action" />
    <UiButton
      v-if="close"
      aria-label="Close"
      icon="i-mingcute-close-line"
      variant="ghost"
      size="sm"
      @click="open = false"
    />
  </div>
</template>
