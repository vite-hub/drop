<script setup lang="ts">
const route = useRoute("review-open")
const doc = route.hash.startsWith("#doc=") ? route.hash.slice(5) : null
const thing = doc === null ? "review" : "document"
useSeoMeta({ title: `Open the ${thing}`, robots: "noindex, nofollow" })

const { data: me } = await useMe()
const ready = useMounted()
const error = ref("")
const prompting = doc === null && "prompt" in route.query
const copying = prompting || (doc === null && "copy" in route.query)
const sharing = doc === null && "share" in route.query
const number = Number(route.query.comment)
const comment = doc === null && Number.isSafeInteger(number) && number > 0 ? number : 0
const reply = comment && typeof route.query.reply === "string" ? route.query.reply : undefined
const what = prompting ? "prompt" : reply ? "reply link" : comment ? "comment link" : "review's link"
const link = ref("")
const copied = ref(false)
function closeWindow() {
  if (import.meta.client) window.close()
}
const closeSoon = useTimeoutFn(closeWindow, 1200, { immediate: false })

async function copyLink() {
  try {
    await navigator.clipboard.writeText(link.value)
    copied.value = true
    closeSoon.start()
  } catch {
    copied.value = false
  }
}

onMounted(async () => {
  const token = route.hash.slice(1)
  if (!doc && !token)
    return (error.value = `Press Comment on the site first, then ${copying ? "copy" : "open"} the review from there.`)
  if (!me.value) return
  if (prompting && "comment" in route.query && !comment) return (error.value = "Invalid comment number.")
  try {
    const path = typeof route.query.path === "string" ? route.query.path : undefined
    const found = await openReview(
      doc === null ? { token, path, comment: comment || undefined, prompt: prompting || undefined } : { doc },
    )
    const query = new URLSearchParams()
    if (sharing) query.set("share", "1")
    if (reply) query.set("reply", reply)
    const withActions = (url: string) => (query.size ? `${url}${url.includes("?") ? "&" : "?"}${query}` : url)
    if (!copying || !("link" in found) || !found.link) return await navigateTo(withActions(found.to), { replace: true })
    if (!prompting) link.value = withActions(found.link)
    else {
      const text = "prompt" in found ? found.prompt : null
      if (!text)
        return (error.value = comment
          ? `Comment #${comment} isn't waiting for an answer.`
          : "No comment on this review is waiting for an answer.")
      link.value = text
    }
    await copyLink()
  } catch (cause) {
    reportClientError("review-open", cause)
    error.value = errorText(cause, copying ? `Couldn't copy this ${what}.` : `Couldn't open this ${thing}.`)
  }
})

const signInTo = computed(() => ({ path: "/signin", query: { redirect: route.fullPath } }))
</script>

<template>
  <main class="grid min-h-dvh place-items-center bg-default px-4 py-12">
    <div class="w-full max-w-sm">
      <NuxtLink
        class="mb-8 flex items-center justify-center gap-2 font-semibold tracking-tight text-highlighted"
        to="/"
      >
        <DropMark class="h-5 w-7" />Drop
      </NuxtLink>
      <div class="rounded-xl border border-default bg-default p-6">
        <template v-if="ready && error">
          <h1 class="text-lg font-semibold tracking-tight text-highlighted">
            {{ copying ? `Can't copy the ${what}` : `Can't open the ${thing}` }}
          </h1>
          <p class="mt-2 text-sm leading-relaxed text-muted" role="alert">{{ error }}</p>
        </template>
        <template v-else-if="ready && !me">
          <h1 class="text-lg font-semibold tracking-tight text-highlighted">
            {{ copying ? `Sign in to copy the ${what}` : `Sign in to open the ${thing}` }}
          </h1>
          <p class="mt-2 text-sm leading-relaxed text-muted">
            {{
              doc === null
                ? "Only people this review is shared with can open it. Your comments still reach its owner."
                : "Only people this doc is shared with can open it."
            }}
          </p>
          <UiButton block class="mt-6" icon="i-simple-icons-github" label="Sign in with GitHub" :to="signInTo" />
        </template>
        <template v-else-if="ready && link">
          <h1 class="text-lg font-semibold tracking-tight text-highlighted" role="status">
            {{ copied ? (prompting ? "Prompt copied" : "Link copied") : `The ${what}` }}
          </h1>
          <p class="mt-2 truncate text-sm text-muted">{{ link }}</p>
          <UiButton
            v-if="!copied"
            block
            class="mt-6"
            icon="i-mingcute-link-line"
            :label="prompting ? 'Copy prompt' : 'Copy link'"
            @click="copyLink"
          />
        </template>
        <template v-else>
          <UiSkeleton class="h-6 w-2/3" />
          <UiSkeleton class="mt-3 h-4 w-full" />
        </template>
      </div>
    </div>
  </main>
</template>
