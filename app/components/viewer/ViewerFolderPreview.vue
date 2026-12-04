<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import { planDocument } from "#shared/documents"
import { linkedDropTarget } from "#shared/links"
import { videoType } from "#shared/plans"
import { linkSource } from "#shared/resources"
import type { DropDetail, DropSummary } from "#shared/types"

const props = defineProps<{ child: DropSummary; to: string; title: string; renames?: boolean }>()
const emit = defineEmits<{ close: []; rename: [title: string | null] }>()
const renaming = ref(false)
function renamed(title: string | null) {
  renaming.value = false
  emit("rename", title)
}
const origin = useRequestURL().origin
const target = computed(() => (props.child.href ? linkedDropTarget(props.child.href, origin) : null))
const shownId = computed(() => target.value?.id ?? props.child.id)
const version = computed(() => target.value?.version)
const { data: detail } = useApi<DropDetail>(() => `/api/drops/${shownId.value}`, {
  key: () => keys.drop(shownId.value, version.value),
  query: computed(() => (version.value === undefined ? {} : { v: version.value })),
  server: false,
})
const link = useShareUrl(() => props.child)
const colorMode = useColorMode()
const dark = computed(() => colorMode.value === "dark")
const url = computed(() => detail.value?.url)
const shown = computed(() => (target.value && detail.value) || props.child)
const video = computed(() => (shown.value.kind === "file" ? videoType(shown.value.filename) : undefined))
const COMPACT_CSS =
  "<style>main{width:auto;padding:1rem 1.25rem 2rem}.typeset{font-size:.875rem;--typeset-leading:1.6}</style>"
const srcdoc = computed(() => {
  const drop = detail.value
  if (!drop) return ""
  if (drop.kind === "markdown" && drop.html)
    return planDocument("markdown", drop.content ?? "", dark.value, drop.html).replace(
      "</head>",
      `${COMPACT_CSS}</head>`,
    )
  if (drop.kind === "html" && drop.content) return planDocument("html", drop.content, dark.value)
  if (drop.kind === "file" && drop.html) return planDocument("file", "", dark.value, drop.html)
  return ""
})
const about = computed(() =>
  [
    KIND_LABELS[props.child.kind],
    props.child.kind === "folder"
      ? itemCount(props.child.items ?? 0)
      : props.child.where
        ? `in ${props.child.where.title}`
        : props.child.href
          ? linkSource(props.child.href)
          : props.child.size
            ? formatBytes(props.child.size)
            : null,
    props.child.owner?.name,
  ]
    .filter(Boolean)
    .join(" · "),
)
</script>

<template>
  <div class="flex h-full flex-col">
    <div class="flex shrink-0 items-start gap-2 border-b border-default py-2.5 pr-2 pl-4">
      <div class="min-w-0 flex-1">
        <ViewerRename v-if="renaming" :label="`Rename ${title}`" :title @done="renamed" />
        <p
          v-else
          class="truncate text-sm font-medium text-highlighted"
          :class="renames && 'cursor-text'"
          :title="renames ? `${title} · Double-click to rename` : title"
          @dblclick="renaming = Boolean(renames)"
        >
          {{ title }}
        </p>
        <p class="mt-0.5 truncate text-xs text-muted">{{ about }}</p>
      </div>
      <UTooltip text="Close preview">
        <UButton
          aria-label="Close preview"
          color="neutral"
          icon="i-mingcute-close-line"
          size="sm"
          variant="ghost"
          @click="emit('close')"
        />
      </UTooltip>
    </div>
    <div class="relative grid min-h-0 flex-1 place-items-center overflow-hidden bg-muted">
      <img
        v-if="shown.kind === 'image' && (url || shown.thumbnail)"
        :alt="child.title"
        class="max-h-full max-w-full object-contain p-4"
        :src="url || shown.thumbnail"
      />
      <video v-else-if="video && url" class="max-h-full max-w-full" controls preload="metadata">
        <source :src="url" :type="video" />
      </video>
      <iframe
        v-else-if="srcdoc"
        class="absolute inset-0 size-full bg-default"
        sandbox=""
        :srcdoc
        :title="child.title"
      />
      <div v-else class="px-6 text-center">
        <ViewerResourceIcon v-if="child.href" class="mx-auto size-10!" :url="child.href" />
        <UIcon v-else :name="KIND_ICONS[child.kind]" class="size-10 text-dimmed" />
        <p v-if="detail?.excerpt" class="mt-3 line-clamp-4 text-sm text-muted">{{ detail.excerpt }}</p>
      </div>
    </div>
    <div class="shrink-0 space-y-3 border-t border-default p-3">
      <p class="flex min-w-0 items-center gap-1.5 px-1 text-xs text-muted">
        <AgentIcon class="size-3.5" :kind="child.actorKind" :name="child.harness ?? child.actorName" />
        <span class="min-w-0 truncate"
          ><span class="text-default">{{ child.harness ?? child.actorName }}</span
          ><span v-if="child.harness" class="text-dimmed"> via {{ child.actorName }}</span>
          {{ child.version > 1 ? "updated it" : "added it" }}
          <RelativeTime format="short" :at="child.updatedAt"
        /></span>
      </p>
      <div class="flex gap-2">
        <UButton
          block
          class="flex-1"
          color="neutral"
          label="Open"
          :rel="child.href ? 'noopener noreferrer' : undefined"
          size="sm"
          :target="child.href ? '_blank' : undefined"
          :to="to"
        />
        <UTooltip text="Copy link">
          <DropCopyButton
            aria-label="Copy link"
            icon="i-mingcute-link-line"
            size="sm"
            :value="child.href ?? link"
            variant="outline"
          />
        </UTooltip>
        <UTooltip v-if="url && child.kind !== 'folder'" text="Download">
          <UButton
            aria-label="Download"
            color="neutral"
            :download="child.filename"
            :href="url"
            icon="i-mingcute-download-2-line"
            size="sm"
            variant="outline"
          />
        </UTooltip>
      </div>
    </div>
  </div>
</template>
