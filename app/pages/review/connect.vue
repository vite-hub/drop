<script setup lang="ts">
useSeoMeta({ title: "Comment on a site", robots: "noindex, nofollow" })

const route = useRoute("review-connect")
const { data: me } = await useMe()
const ready = useMounted()
const origin = computed(() => textValue(route.query.origin) ?? "")
const host = computed(() => (URL.canParse(origin.value) ? new URL(origin.value).host : origin.value))

const state = ref<"loading" | "guest" | "choose" | "signin" | "none" | "done" | "lost" | "error">("loading")
const sites = ref<ReviewSite[]>([])
const issued = ref<ReviewToken | null>(null)
const name = ref("")
const pending = ref<string | null>(null)
const error = ref("")
function closeWindow() {
  if (import.meta.client) window.close()
}
const closeSoon = useTimeoutFn(closeWindow, 800, { immediate: false })

function handOver(answer: ReviewToken) {
  issued.value = answer
  if (!window.opener) return (state.value = "lost")
  window.opener.postMessage(
    { __dropReview: true, token: answer.token, expiresAt: answer.expiresAt, name: answer.name, title: answer.title },
    answer.origin,
  )
  state.value = "done"
  closeSoon.start()
}

async function connect(site: ReviewSite) {
  pending.value = site.choice
  error.value = ""
  try {
    handOver(
      await issueReviewToken({ origin: origin.value, choice: site.choice, ...(me.value ? {} : { name: name.value }) }),
    )
  } catch (cause) {
    reportClientError("review-connect", cause)
    error.value = errorText(cause, "Couldn't connect to this review.")
    state.value = "error"
  } finally {
    pending.value = null
  }
}

async function start() {
  pending.value = "start"
  error.value = ""
  try {
    await startSiteReview(origin.value)
    const [site] = (await reviewSites(origin.value)).sites
    if (!site) throw new Error("Couldn't find the new review. Click Comment on the site again.")
    await connect(site)
  } catch (cause) {
    reportClientError("review-start", cause)
    error.value = errorText(cause, "Couldn't start a review of this site.")
    state.value = "error"
  } finally {
    pending.value = null
  }
}

onMounted(async () => {
  if (!origin.value) {
    error.value = "Missing site address. Click Comment on the site again."
    state.value = "error"
    return
  }
  try {
    sites.value = (await reviewSites(origin.value)).sites
  } catch (cause) {
    if (!me.value && statusOf(cause) === 401) return void (state.value = "signin")
    reportClientError("review-sites", cause)
    error.value = errorText(cause, "Couldn't look up this site's review.")
    state.value = "error"
    return
  }
  if (!sites.value.length) state.value = me.value ? "none" : "signin"
  else if (!me.value) state.value = "guest"
  else if (sites.value.length === 1) await connect(sites.value[0]!)
  else state.value = "choose"
})

const extension = useExtension()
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
        <template v-if="!ready || state === 'loading'">
          <UiSkeleton class="h-6 w-2/3" />
          <UiSkeleton class="mt-3 h-4 w-full" />
          <UiSkeleton class="mt-6 h-9 w-full" />
        </template>

        <template v-else-if="state === 'guest'">
          <h1 class="text-lg font-semibold tracking-tight text-highlighted">
            Comment on {{ sites.length === 1 ? sites[0]!.title : host }}
          </h1>
          <p class="mt-2 text-sm leading-relaxed text-muted">
            Comments save to Drop with a screenshot from
            <span class="font-mono text-highlighted">{{ host }}</span>.
          </p>
          <UiFormField class="mt-6" label="Your name" hint="Optional">
            <UiInput
              v-model="name"
              autocomplete="name"
              class="w-full"
              :maxlength="60"
              placeholder="Guest"
              @keydown.enter="sites.length === 1 && connect(sites[0]!)"
            />
          </UiFormField>
          <UiButton
            v-if="sites.length === 1"
            block
            class="mt-4"
            label="Continue as guest"
            :loading="pending !== null"
            @click="connect(sites[0]!)"
          />
          <template v-else>
            <p class="mt-6 text-sm font-medium text-highlighted">Pick the review</p>
            <ReviewSiteList class="mt-2" :pending="pending" :sites="sites" @pick="connect" />
          </template>
          <UiButton
            block
            class="mt-2"
            icon="i-simple-icons-github"
            label="Sign in with GitHub"
            :to="signInTo"
            variant="outline"
          />
        </template>

        <template v-else-if="state === 'choose'">
          <h1 class="text-lg font-semibold tracking-tight text-highlighted">Pick the review</h1>
          <p class="mt-2 text-sm leading-relaxed text-muted">
            Multiple reviews cover <span class="font-mono text-highlighted">{{ host }}</span>. Pick one for your
            comments.
          </p>
          <ReviewSiteList class="mt-6" :pending="pending" :sites="sites" @pick="connect" />
        </template>

        <template v-else-if="state === 'signin'">
          <h1 class="text-lg font-semibold tracking-tight text-highlighted">Sign in to comment</h1>
          <p class="mt-2 text-sm leading-relaxed text-muted">
            Sign in to comment on <span class="font-mono text-highlighted">{{ host }}</span>, or ask the owner for a
            link that lets anyone comment.
          </p>
          <UiButton block class="mt-6" icon="i-simple-icons-github" label="Sign in with GitHub" :to="signInTo" />
        </template>

        <template v-else-if="state === 'none'">
          <h1 class="text-lg font-semibold tracking-tight text-highlighted">Start reviewing {{ host }}</h1>
          <p class="mt-2 text-sm leading-relaxed text-muted">
            No review of <span class="font-mono text-highlighted">{{ host }}</span> is shared with you yet. Start one in
            your Site reviews folder.
          </p>
          <UiButton block class="mt-6" label="Start review" :loading="pending === 'start'" @click="start" />
        </template>

        <template v-else-if="state === 'done'">
          <div class="flex items-center gap-3">
            <Icon name="i-mingcute-check-circle-line" class="size-6 shrink-0 text-muted" />
            <h1 class="text-lg font-semibold tracking-tight text-highlighted">Connected</h1>
          </div>
          <p class="mt-2 text-sm leading-relaxed text-muted">
            Drag on {{ host }} to comment. Saved to {{ issued?.title }}. This window closes automatically.
          </p>
        </template>

        <template v-else-if="state === 'lost'">
          <h1 class="text-lg font-semibold tracking-tight text-highlighted">Return to the site</h1>
          <p class="mt-2 text-sm leading-relaxed text-muted">
            This window lost its connection to {{ host }}. Click Comment there again{{ me ? " to connect" : "" }}.
          </p>
        </template>

        <template v-else>
          <h1 class="text-lg font-semibold tracking-tight text-highlighted">Can't comment here</h1>
          <p class="mt-2 text-sm leading-relaxed text-muted" role="alert">{{ error }}</p>
        </template>
      </div>
      <p v-if="extension.prompt.value" class="mt-4 text-center text-sm text-pretty text-muted" data-extension-prompt>
        Skip this window next time:
        <NuxtLink class="text-highlighted underline underline-offset-2" :to="extension.link.value" target="_blank"
          >install the Drop extension</NuxtLink
        >.
      </p>
    </div>
  </main>
</template>
