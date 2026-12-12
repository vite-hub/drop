<script setup lang="ts">
import { MarkdownDocument } from "@comark/vue"

const SHOWN = 12

const releases = useContent("releases")
const { data } = await useAsyncData("releases", async () => {
  const newest = (await releases.list())
    .toSorted((a, b) => b.meta.stem.localeCompare(a.meta.stem, "en", { numeric: true }))
    .slice(0, SHOWN)
  return (await Promise.all(newest.map((release) => releases.get(release.path)))).filter((release) => !!release)
})

const { version, markRead } = useReleaseNotice()
onMounted(() => {
  if (data.value?.some((release) => release.meta.stem === version)) markRead()
})
</script>

<template>
  <DocsPage title="What's new" lead="What changed in each release of Drop, newest first.">
    <section
      v-for="release in data"
      :id="`v${release.meta.stem}`"
      :key="release.path"
      class="scroll-mt-16 in-[#drop-panel-docs]:scroll-mt-6"
    >
      <p class="label-mono normal-case">v{{ release.meta.stem }} · {{ releaseDate(String(release.data.date)) }}</p>
      <h2 class="mt-2 mb-4 text-xl font-semibold tracking-tight text-balance text-highlighted">
        {{ release.data.title }}
      </h2>
      <MarkdownDocument :value="release" class="docs-prose docs-markdown" />
    </section>
    <p class="text-sm text-muted">
      Every release, with its commits, is on
      <a class="underline underline-offset-4" href="https://github.com/vite-hub/drop/releases">GitHub</a>.
    </p>
  </DocsPage>
</template>
