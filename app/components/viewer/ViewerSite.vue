<script setup lang="ts">
import { isSitePattern, reviewBookmarklet, reviewSnippet, siteCovers, siteHost, sitePageUrl } from "#shared/review"
import type { DropComment, DropDetail, SiteReviewItem } from "#shared/types"

const props = defineProps<{
  drop: DropDetail
  address?: string
  build?: string
  dockTop?: number
  agent?: boolean
  reviewing: boolean
  comments: DropComment[]
  screenshots: Map<string, SiteReviewItem["screenshot"]>
}>()
const emit = defineEmits<{
  navigate: [address?: URL, initial?: boolean]
  commit: [sha: string]
  comment: []
  browse: []
  copyLink: [comment: DropComment]
  copyPrompt: [comment: DropComment]
  sendToAgent: [comment: DropComment]
  copyImage: [comment: DropComment, url: string]
  focus: [comment: DropComment]
  resolve: [id: string, resolved: boolean]
}>()

const { data: me } = useMe()
const origin = useRequestURL().origin
const here = useHerePath()
const snippet = reviewSnippet(origin)
const bookmarklet = reviewBookmarklet(origin)
const host = computed(() => (props.drop.siteUrl ? siteHost(props.drop.siteUrl) : ""))
const pattern = computed(() => Boolean(props.drop.siteUrl && isSitePattern(props.drop.siteUrl)))
const overview = ref(false)
const framed = computed(() => !overview.value && props.address)
const previews = computed(() => {
  const origins = new Set<string>()
  for (const comment of props.comments.toSorted((a, b) => b.createdAt - a.createdAt)) {
    const url = sitePageUrl(props.drop.siteUrl, comment.page)
    if (url) origins.add(url.origin)
  }
  return [...origins].map((url) => new URL(url))
})
type Browser = "chrome" | "firefox" | "safari"
const browser = ref<Browser>("chrome")
onMounted(() => {
  const agent = navigator.userAgent
  if (/Firefox\//.test(agent)) browser.value = "firefox"
  else if (/Safari\//.test(agent) && !/Chrome\/|Chromium\//.test(agent)) browser.value = "safari"
})
const BAR_KEYS = ["meta", "shift", "b"]
const bar = computed(
  () => ({ chrome: "bookmarks bar", firefox: "bookmarks toolbar", safari: "Favorites bar" })[browser.value],
)
const afterBar = computed(
  () =>
    (browser.value === "firefox" ? ", or right-click it and choose Bookmark Link. Then click" : ", then click") +
    ` it on any page of ${host.value}.`,
)
const typed = ref("")
const addressCovered = computed(() => siteCovers(props.drop.siteUrl, typed.value))
const addressError = ref("")
watch(typed, () => (addressError.value = ""))
const example = computed(() => props.drop.siteUrl?.replace(/\*+/, "pr123") ?? "")

const siteFrame = useTemplateRef<{
  pending: boolean
  capturing: boolean
}>("siteFrame")
defineExpose({
  capturing: computed(() => siteFrame.value?.capturing ?? false),
  canDraw: computed(() => Boolean(framed.value)),
  pending: computed(() => siteFrame.value?.pending ?? false),
  showPreview: () => (overview.value = false),
})
function showOverview() {
  overview.value = true
  emit("browse")
}
function navigate(url?: URL, initial?: boolean) {
  overview.value = false
  typed.value = ""
  emit("navigate", url, initial)
}
const extension = useExtension()
const setupParts = computed(() =>
  [extension.prompt.value && "extension", props.drop.isOwner && "script tag", "bookmarklet"].filter(Boolean).join(", "),
)
function openHere(event: SubmitEvent) {
  if (addressCovered.value) {
    navigate(new URL(typed.value))
    return
  }
  addressError.value = `Enter a preview that matches ${props.drop.siteUrl}, like ${example.value}.`
  if (event.currentTarget instanceof HTMLFormElement) event.currentTarget.querySelector("input")?.focus()
}
</script>

<template>
  <ViewerSiteFrame
    v-if="framed"
    ref="siteFrame"
    :address="framed"
    :build="build"
    :agent="agent"
    :dock-top="dockTop"
    :drop="drop"
    :reviewing="reviewing"
    @close="showOverview"
    @browse="emit('browse')"
    @commit="emit('commit', $event)"
    @comment="emit('comment')"
    @navigate="navigate"
  />
  <div v-else class="min-h-0 flex-1 overflow-y-auto">
    <div class="mx-auto max-w-3xl space-y-8 px-4 pt-10 pb-36 sm:px-6 sm:pb-28">
      <section v-if="props.address" class="space-y-3">
        <div class="flex items-center justify-between gap-2">
          <h2 class="truncate text-base font-medium text-highlighted">{{ build || siteHost(props.address) }}</h2>
          <UiButton v-if="pattern" label="All previews" variant="ghost" size="sm" @click="navigate()" />
        </div>
        <p v-if="build" class="truncate font-mono text-sm text-muted">{{ props.address }}</p>
        <div class="flex flex-wrap gap-2">
          <UiButton icon="i-mingcute-arrow-left-line" label="Back to preview" @click="overview = false" />
          <UiButton
            external
            icon="i-mingcute-external-link-line"
            label="Open page"
            target="_blank"
            :to="props.address"
            variant="outline"
          />
        </div>
      </section>
      <section v-else class="space-y-3">
        <h2 class="text-lg font-medium text-highlighted">Choose a preview</h2>
        <p class="text-sm text-pretty text-muted">
          Paste a build URL that matches <span class="font-mono text-default">{{ drop.siteUrl }}</span>.
        </p>
        <form class="flex flex-wrap items-center gap-2" novalidate @submit.prevent="openHere">
          <UiInput
            v-model="typed"
            class="min-w-0 flex-[1_1_16rem]"
            :highlight="Boolean(addressError)"
            icon="i-mingcute-world-2-line"
            :placeholder="example"
            size="lg"
            spellcheck="false"
            type="url"
            autocomplete="off"
            name="address"
            :ui="{ base: 'font-mono' }"
            aria-label="Address to review"
            :aria-invalid="Boolean(addressError) || undefined"
            :aria-describedby="addressError ? 'site-address-error' : undefined"
          />
          <UiButton label="Open preview" size="lg" trailing-icon="i-mingcute-arrow-right-line" type="submit" />
          <UiTooltip v-if="addressCovered" text="Open in a new tab">
            <UiButton
              aria-label="Open in a new tab"
              external
              icon="i-mingcute-external-link-line"
              size="lg"
              target="_blank"
              :to="typed"
              variant="outline"
            />
          </UiTooltip>
        </form>
        <p v-if="addressError" id="site-address-error" class="text-sm text-pretty text-error" role="alert">
          {{ addressError }}
        </p>
        <div v-if="previews.length" class="space-y-2 pt-2">
          <h3 class="text-sm font-medium text-highlighted">Previews with comments</h3>
          <div class="flex flex-wrap gap-2">
            <UiButton
              v-for="url in previews"
              :key="url.origin"
              class="max-w-full"
              :label="url.host"
              size="sm"
              variant="outline"
              @click="navigate(url)"
            />
          </div>
        </div>
      </section>

      <p v-if="!drop.canComment" class="text-sm text-muted">
        View only.
        <NuxtLink v-if="!me" class="underline" :to="{ path: '/signin', query: { redirect: here } }"
          >Sign in to comment</NuxtLink
        >
      </p>

      <details v-if="drop.canComment" class="group/setup rounded-lg border border-default">
        <summary
          class="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-4 text-sm font-medium text-highlighted transition-colors duration-150 select-none focus-visible:ring-2 focus-visible:ring-inverted focus-visible:outline-none pointer-fine:hover:bg-elevated/50 [&::-webkit-details-marker]:hidden"
        >
          <Icon
            name="i-mingcute-right-line"
            class="size-4 text-muted transition-transform duration-150 ease-(--ease-out) group-open/setup:rotate-90 motion-reduce:transition-none"
          />
          Comment outside Drop
          <span class="ml-auto text-xs font-normal text-muted first-letter:uppercase">{{ setupParts }}</span>
        </summary>
        <ul class="divide-y divide-default border-t border-default px-4">
          <li
            v-if="extension.prompt.value"
            class="flex flex-wrap items-center gap-x-6 gap-y-3 py-4"
            data-extension-prompt
          >
            <div class="min-w-0 flex-1 space-y-1">
              <h3 class="text-sm font-medium text-highlighted">Install the extension</h3>
              <p class="text-sm text-pretty text-muted">
                Comment on {{ host }} itself: press Drop in your browser's toolbar on any of its pages. Nothing changes
                on the site, and it works where this page stays blank.
              </p>
            </div>
            <UiButton
              class="shrink-0"
              icon="i-mingcute-download-2-line"
              label="Install"
              size="sm"
              :to="extension.link.value"
              variant="outline"
            />
          </li>
          <li v-if="drop.isOwner" class="space-y-3 py-4">
            <div class="space-y-1">
              <h3 class="text-sm font-medium text-highlighted">Add a script tag (works for everyone)</h3>
              <p class="text-sm text-pretty text-muted">
                Add this tag to preview builds, never production. Each preview gets a Comment button, and only people
                this review is shared with can use it. A strict Content Security Policy needs to allow {{ origin }}.
              </p>
            </div>
            <AgentsCodeBlock :code="snippet" />
          </li>
          <li class="flex flex-wrap items-center gap-x-6 gap-y-3 py-4">
            <div class="min-w-0 flex-1 space-y-1">
              <h3 class="text-sm font-medium text-highlighted">Bookmarklet</h3>
              <p class="text-sm text-pretty text-muted">
                Nothing to install; it lasts until you reload. Drag the button to your {{ bar }}
                <span class="inline-flex gap-0.5 align-middle"
                  ><UiKbd v-for="key in BAR_KEYS" :key="key" :value="key" /></span
                >{{ afterBar }}
              </p>
            </div>
            <UiTooltip :text="`Drag it to your ${bar}, then click it on any page of ${host}`">
              <a
                class="inline-flex h-8 shrink-0 cursor-grab items-center gap-1.5 rounded-md border border-default bg-elevated px-3 text-sm font-medium text-highlighted transition-colors hover:bg-accented focus-visible:ring-2 focus-visible:ring-inverted focus-visible:outline-none active:cursor-grabbing"
                :href="bookmarklet"
                @click.prevent
              >
                <Icon :name="COMMENT_ICON" class="size-4 text-muted" />Review with Drop
              </a>
            </UiTooltip>
          </li>
        </ul>
      </details>

      <ViewerSiteComments
        :can-comment="drop.canComment"
        :comments="comments"
        :site-url="drop.siteUrl"
        :pattern="pattern"
        :screenshots="screenshots"
        @copy-image="(comment, url) => emit('copyImage', comment, url)"
        @copy-link="emit('copyLink', $event)"
        @copy-prompt="emit('copyPrompt', $event)"
        @send-to-agent="emit('sendToAgent', $event)"
        @focus="emit('focus', $event)"
        @resolve="(id, resolved) => emit('resolve', id, resolved)"
      >
        <InboxFollow v-if="me && !drop.role && !drop.trashedAt" :all-previews="pattern" :drop="drop" />
      </ViewerSiteComments>
    </div>
  </div>
</template>
