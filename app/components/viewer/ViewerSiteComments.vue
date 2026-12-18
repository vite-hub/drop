<script setup lang="ts">
import { RelativeTime } from "vite-hub/ui"
import { writtenBy } from "#shared/agents"
import { awaitsAgent } from "#shared/feedback"
import { previewLabel, sitePageUrl } from "#shared/review"
import type { DropComment, SiteReviewItem } from "#shared/types"

const props = defineProps<{
  comments: DropComment[]
  screenshots: Map<string, SiteReviewItem["screenshot"]>
  canComment: boolean
  pattern: boolean
  siteUrl?: string
}>()
const emit = defineEmits<{
  copyLink: [comment: DropComment]
  copyPrompt: [comment: DropComment]
  sendToAgent: [comment: DropComment]
  copyImage: [comment: DropComment, url: string]
  focus: [comment: DropComment]
  resolve: [id: string, resolved: boolean]
}>()

const { canResolve } = injectDropComments()!
const agentOwner = useAgentOwner()
const filter = ref<"open" | "resolved">("open")
const openCount = computed(() => props.comments.filter((comment) => !comment.resolved).length)
const resolvedCount = computed(() => props.comments.length - openCount.value)
watch(resolvedCount, (count) => {
  if (!count) filter.value = "open"
})
const tabs = computed(() => [
  { label: "Open", value: "open", badge: openCount.value },
  { label: "Resolved", value: "resolved", badge: resolvedCount.value },
])
const visible = computed(() =>
  props.comments
    .filter((comment) => comment.resolved === (filter.value === "resolved"))
    .toSorted((a, b) => b.createdAt - a.createdAt)
    .map((comment) => ({ comment, url: sitePageUrl(props.siteUrl, comment.page) })),
)
function pageLabel(url: URL) {
  const path = url.pathname + url.search + url.hash
  return props.pattern ? `${previewLabel(props.siteUrl ?? "", url.origin) ?? url.hostname} ${path}` : path
}
</script>

<template>
  <section class="space-y-4" aria-labelledby="site-comments-heading">
    <div class="flex min-h-8 flex-wrap items-center gap-2">
      <h2 id="site-comments-heading" class="mr-auto text-sm font-medium text-highlighted">
        Comments
        <span v-if="openCount" class="ml-1 font-mono text-xs font-normal text-muted">{{ openCount }} open</span>
      </h2>
      <slot />
      <UiTabs v-if="resolvedCount" v-model="filter" :items="tabs" size="xs" />
    </div>
    <p
      v-if="!visible.length"
      class="rounded-lg border border-dashed border-default px-6 py-10 text-center text-sm text-pretty text-muted"
    >
      {{
        filter === "resolved"
          ? "Nothing resolved yet."
          : comments.length
            ? "Every comment is resolved."
            : canComment
              ? "No comments yet. Open a preview and drag over anything to comment on it."
              : "No comments yet."
      }}
    </p>
    <TransitionGroup
      v-else
      :key="filter"
      class="divide-y divide-default overflow-hidden rounded-lg border border-default"
      enter-active-class="motion-safe:transition-[opacity,translate] motion-safe:duration-200 motion-safe:ease-(--ease-out)"
      enter-from-class="opacity-0 translate-y-1"
      tag="ul"
    >
      <li
        v-for="{ comment, url } in visible"
        :key="comment.id"
        class="group/row relative flex gap-4 p-3 transition-colors duration-150 has-[[data-comment-id]:focus-visible]:bg-elevated/50 pointer-fine:hover:bg-elevated/50"
      >
        <figure
          class="flex h-20 w-32 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted p-1.5 max-sm:hidden"
        >
          <span v-if="screenshots.get(comment.id)" class="relative block">
            <img
              :src="screenshots.get(comment.id)!.url"
              :alt="`Screenshot of ${comment.page || 'the reviewed page'}`"
              class="block max-h-17 max-w-full rounded-[3px] object-contain outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10"
              loading="lazy"
            />
            <span
              v-if="comment.ow || comment.oh"
              aria-hidden="true"
              class="pointer-events-none absolute rounded-[2px] border-[1.5px] border-neutral-950 shadow-[0_0_0_1.5px_rgb(255_255_255_/_0.85)]"
              :style="{
                left: `${comment.ox / 10}%`,
                top: `${comment.oy / 10}%`,
                width: `${comment.ow / 10}%`,
                height: `${comment.oh / 10}%`,
              }"
            />
          </span>
          <Icon v-else :name="COMMENT_ICON" class="size-5 text-dimmed" />
        </figure>
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <button
            :data-comment-id="comment.id"
            class="flex min-w-0 cursor-pointer items-center gap-x-2 text-left outline-none before:absolute before:inset-0 max-sm:flex-wrap"
            :class="
              !comment.delivery && [
                screenshots.get(comment.id) ? 'pr-16 pointer-coarse:pr-20' : 'pr-8 pointer-coarse:pr-10',
                ['', 'mr-8 pointer-coarse:mr-11', 'mr-16 pointer-coarse:mr-22'][
                  Number(awaitsAgent(comment)) + Number(agentOwner && needsLook(comment))
                ],
              ]
            "
            type="button"
            @click="emit('focus', comment)"
          >
            <UiAvatar
              :alt="writtenBy(comment)"
              :src="(comment.agent ? comment.agent.image : comment.authorImage) ?? undefined"
              size="3xs"
            />
            <span class="truncate text-sm font-medium text-highlighted max-sm:flex-1">{{ writtenBy(comment) }}</span>
            <Icon
              v-if="comment.delivery"
              :aria-label="waitingLabel(comment.delivery)"
              class="size-3.5 text-muted"
              name="i-mingcute-time-line"
              role="img"
            />
            <span v-else class="font-mono text-xs text-muted">#{{ comment.n }}</span>
            <span class="flex min-w-0 flex-1 items-center gap-1 font-mono text-xs text-muted max-sm:basis-full">
              <span class="max-sm:hidden">·</span>
              <RelativeTime class="shrink-0" format="short" :at="comment.createdAt" />
              <span v-if="comment.page" class="ml-auto truncate text-[11px] text-dimmed" :title="comment.page">
                {{ url ? pageLabel(url) : comment.page }}
              </span>
            </span>
          </button>
          <div
            v-if="!comment.delivery"
            class="absolute top-2 right-2 flex gap-1 pointer-coarse:top-0 pointer-coarse:right-0 pointer-coarse:gap-0"
          >
            <UiTooltip v-if="awaitsAgent(comment)" text="Copy prompt for this comment">
              <UiButton
                :aria-label="`Copy prompt for comment #${comment.n}`"
                class="touch-manipulation text-muted pointer-coarse:size-11"
                icon="i-mingcute-copy-2-line"
                size="xs"
                variant="ghost"
                @click="emit('copyPrompt', comment)"
              />
            </UiTooltip>
            <UiTooltip v-if="agentOwner && needsLook(comment)" text="Send to agent">
              <UiButton
                :aria-label="`Send comment #${comment.n} to agent`"
                class="touch-manipulation text-muted pointer-coarse:size-11"
                icon="i-mingcute-ai-line"
                size="xs"
                variant="ghost"
                @click="emit('sendToAgent', comment)"
              />
            </UiTooltip>
            <UiTooltip v-if="screenshots.get(comment.id)" text="Copy full screenshot">
              <UiButton
                :aria-label="`Copy full screenshot for comment #${comment.n}`"
                class="touch-manipulation text-muted pointer-coarse:size-11"
                icon="i-mingcute-pic-line"
                size="xs"
                variant="ghost"
                @click="emit('copyImage', comment, screenshots.get(comment.id)!.url)"
              />
            </UiTooltip>
            <UiTooltip text="Copy link">
              <UiButton
                :aria-label="`Copy link to comment #${comment.n}`"
                class="touch-manipulation text-muted pointer-coarse:size-11"
                icon="i-mingcute-link-line"
                size="xs"
                variant="ghost"
                @click="emit('copyLink', comment)"
              />
            </UiTooltip>
          </div>
          <p v-if="comment.body" class="line-clamp-2 text-sm text-pretty wrap-anywhere">{{ comment.body }}</p>
          <p v-else-if="comment.quote" class="line-clamp-2 text-sm text-muted">{{ comment.quote }}</p>
          <div class="relative mt-auto flex min-h-6 items-center gap-3 text-xs text-muted">
            <span v-if="comment.replies.length" class="flex shrink-0 items-center gap-1">
              <Icon :name="COMMENT_ICON" class="size-3.5" />{{
                comment.replies.length === 1 ? "1 reply" : `${comment.replies.length} replies`
              }}
            </span>
            <span class="ml-auto flex shrink-0 items-center gap-3">
              <a
                v-if="url"
                class="inline-flex min-h-6 items-center gap-1 hover:text-highlighted pointer-coarse:min-h-11"
                :href="url.href"
                target="_blank"
                rel="noopener noreferrer"
              >
                Open page <Icon name="i-mingcute-external-link-line" class="size-3.5" />
              </a>
              <button
                v-if="!comment.delivery && canResolve(comment.authorId)"
                class="min-h-6 cursor-pointer hover:text-highlighted pointer-coarse:min-h-11"
                type="button"
                @click="emit('resolve', comment.id, !comment.resolved)"
              >
                {{ comment.resolved ? "Reopen" : "Resolve" }}
              </button>
            </span>
          </div>
        </div>
      </li>
    </TransitionGroup>
  </section>
</template>
