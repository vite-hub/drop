<script setup lang="ts">
const notice = useQuotaNotice()
const open = computed({
  get: () => Boolean(notice.value),
  set: (value) => {
    if (!value) notice.value = null
  },
})
</script>

<template>
  <UiModal v-model:open="open" title="Plan limit reached" :description="notice?.message">
    <template #footer>
      <div v-if="notice" class="flex flex-wrap gap-2">
        <UiButton label="Deploy your own" :to="notice.selfHostUrl" variant="outline" @click="open = false" />
      </div>
    </template>
  </UiModal>
</template>
