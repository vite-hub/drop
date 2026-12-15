<script setup lang="ts">
const { version, markRead, to } = useReleaseNotice()
const releases = useContent("releases")
const { data: release, status, refresh } = useAsyncData(`release:${version}`, () => releases.get(`/${version}`))
if (import.meta.client) watch(release, (entry) => entry && markRead(), { immediate: true })
</script>

<template>
  <article class="wrap-anywhere">
    <template v-if="release">
      <div class="flex items-center gap-3 text-xs text-muted">
        <span class="font-mono">Drop v{{ version }}</span>
        <time :datetime="String(release.data.date)">{{ releaseDate(String(release.data.date)) }}</time>
      </div>
      <DocsReleaseNotes :release="release" expanded />
    </template>
    <p v-else-if="status === 'pending'" role="status" class="text-sm text-muted">Loading release notes…</p>
    <div v-else class="flex items-center gap-2 text-sm" role="alert">
      Couldn't load release notes.
      <UiButton label="Try again" size="sm" variant="outline" @click="refresh()" />
    </div>
    <NuxtLink :to="to" class="mt-6 inline-flex items-center gap-1 text-sm text-muted hover:text-highlighted">
      All releases <Icon name="i-mingcute-arrow-right-up-line" class="size-4" />
    </NuxtLink>
  </article>
</template>
