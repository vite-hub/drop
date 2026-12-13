<script setup lang="ts">
import { MarkdownDocument } from "@comark/vue"
import ReleasePill from "~/components/docs/ReleasePill.vue"

const SHOWN = 12

const releases = useContent("releases")
const { data } = await useAsyncData("releases", async () => {
  const newest = (await releases.list())
    .toSorted((a, b) => b.meta.stem.localeCompare(a.meta.stem, "en", { numeric: true }))
    .slice(0, SHOWN)
  return (await Promise.all(newest.map((release) => releases.get(release.path)))).filter((release) => !!release)
})

const entries = computed(() => data.value?.map((release) => ({ release, ...releaseSections(release.nodes) })))

const { version, markRead } = useReleaseNotice()
onMounted(() => {
  if (data.value?.some((release) => release.meta.stem === version)) markRead()
})
</script>

<template>
  <DocsPage title="What's new" lead="What changed in each release of Drop, newest first.">
    <div class="ml-1">
      <section
        v-for="{ release, lead, more, upgrade } in entries"
        :id="`v${release.meta.stem}`"
        :key="release.path"
        class="release relative wrap-anywhere scroll-mt-16 border-l border-default pb-12 pl-5 in-[#drop-panel-docs]:scroll-mt-6 sm:pl-8"
      >
        <span class="release-marker absolute top-1 size-2 rounded-full bg-inverted" />
        <div class="flex items-center gap-3 text-xs text-muted">
          <time :datetime="String(release.data.date)">{{ releaseDate(String(release.data.date)) }}</time>
          <a class="font-mono underline-offset-4 hover:underline" :href="`#v${release.meta.stem}`"
            >v{{ release.meta.stem }}</a
          >
        </div>
        <h2 class="mt-2 mb-3 text-xl font-semibold tracking-tight text-balance text-highlighted">
          {{ release.data.title }}
        </h2>
        <MarkdownDocument :value="{ nodes: lead }" class="docs-prose docs-markdown" />
        <ReleasePill v-if="release.data.demo === 'pill'" />
        <details v-if="more.length" class="mt-3">
          <summary class="w-fit cursor-pointer py-2 text-sm font-medium text-muted hover:text-highlighted">
            More in v{{ release.meta.stem }}
          </summary>
          <MarkdownDocument :value="{ nodes: more }" class="docs-prose docs-markdown mt-2" />
        </details>
        <MarkdownDocument v-if="upgrade.length" :value="{ nodes: upgrade }" class="docs-prose docs-markdown mt-3" />
      </section>
    </div>
    <p class="text-sm text-muted">
      Every release, with its commits, is on
      <a class="underline underline-offset-4" href="https://github.com/vite-hub/drop/releases">GitHub</a>.
    </p>
  </DocsPage>
</template>

<style scoped>
.release:last-child {
  border-color: transparent;
  padding-bottom: 0;
}
.release-marker {
  left: -4.5px;
}
</style>
