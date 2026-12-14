<script setup lang="ts">
import UiAvatar from "../../../../app/components/ui/Avatar.vue"
import UiButton from "../../../../app/components/ui/Button.vue"
import UiKbd from "../../../../app/components/ui/Kbd.vue"

import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from "vue"
import { browser } from "wxt/browser"
import DropMark from "../../../../app/components/DropMark.vue"
import ConnectProblem from "../../components/ConnectProblem.vue"
import DropAddress, { type DropChoice } from "../../components/DropAddress.vue"
import PillSketch from "../../components/PillSketch.vue"
import PinSketch from "../../components/PinSketch.vue"
import SetupDetails from "../../components/SetupDetails.vue"
import { DEFAULT_DROP, hostOf, shortcutKeys, useBackground, useConnect } from "../../lib/page"
import { isFirefox } from "../../lib/permissions"

const STEPS = 3
const TRY_PAGES = [
  {
    url: "https://arxiv.org/pdf/1706.03762",
    icon: "i-mingcute-pdf-line",
    label: "Attention Is All You Need",
    detail: "A research paper, as a PDF",
    pdf: true,
  },
  {
    url: "https://en.wikipedia.org/wiki/Large_language_model",
    icon: "i-mingcute-book-6-line",
    label: "Large language model",
    detail: "An article on Wikipedia",
    pdf: false,
  },
  {
    url: "https://github.com/vuejs/core",
    icon: "i-mingcute-github-line",
    label: "vuejs/core",
    detail: "A README on GitHub",
    pdf: false,
  },
].filter((page) => !(page.pdf && isFirefox))

const { state, error, busy, act } = useBackground()
const { problem, detail, connecting, connect, siteAccess } = useConnect(state)
const params = new URLSearchParams(location.search)
const back = Number(params.get("back")) || undefined
const fromPopup = params.get("from") === "popup"
const step = ref(fromPopup || back !== undefined ? STEPS : 1)
const heading = useTemplateRef<HTMLElement>("heading")
const choice = ref<DropChoice>()
const pinned = ref(false)
const keys = ref<string[]>([])
const skipped = ref(false)
const pageGone = ref(false)
const tried = ref<string>()

onMounted(async () => {
  await act("state.get", {})
  keys.value = await shortcutKeys()
})

const connected = computed(() => !!state.value?.account && siteAccess.value)
const finished = computed(() => step.value === STEPS && (connected.value || skipped.value))

watch([step, connected, skipped], async () => {
  await nextTick()
  heading.value?.focus()
})

const host = computed(() => hostOf(state.value?.drop ?? DEFAULT_DROP))
const who = computed(() => state.value?.account?.name ?? state.value?.account?.email ?? "Your account")

async function saveDrop() {
  const picked = choice.value
  if (!picked) return
  const same = picked.drop === state.value?.drop
  const saved =
    same || (picked.drop === DEFAULT_DROP ? act("deployment.reset", {}) : act("deployment.set", { drop: picked.drop }))
  if (await saved) step.value = STEPS
}

watch(finished, async (ready) => {
  if (!ready) return
  const settings = await browser.action.getUserSettings().catch(() => undefined)
  pinned.value = settings?.isOnToolbar ?? false
})

async function finish() {
  if (back !== undefined && !pageGone.value) {
    const source = await browser.tabs.update(back, { active: true }).catch(() => undefined)
    if (!source && connected.value) {
      pageGone.value = true
      return
    }
    if (source?.windowId !== undefined) {
      await browser.windows.update(source.windowId, { focused: true }).catch(() => undefined)
    }
  }
  const own = await browser.tabs.getCurrent()
  if (own?.id !== undefined) await browser.tabs.remove(own.id)
}

async function connectAccount() {
  if ((await connect()) && back !== undefined) await finish()
}

function tryIt(url: string) {
  tried.value = url
  return browser.tabs.create({ url })
}
</script>

<template>
  <main class="mx-auto flex max-w-xl flex-col gap-6 px-6 py-10 text-sm text-pretty">
    <header class="flex items-center gap-2 border-b border-default pb-4 text-highlighted">
      <DropMark class="h-4 w-7" />
      <span class="font-semibold">Drop</span>
      <span
        v-if="!finished && !fromPopup && back === undefined"
        class="ml-auto text-sm text-muted tabular-nums"
        data-testid="step"
        >Step {{ step }} of {{ STEPS }}</span
      >
    </header>

    <section v-if="step === 1" class="flex flex-col gap-4" data-step="what">
      <h1 ref="heading" tabindex="-1" class="text-xl font-semibold text-balance text-highlighted outline-none">
        Comment on any website
      </h1>
      <ul class="flex flex-col gap-2.5 text-pretty text-default">
        <li class="flex gap-3">
          <Icon name="i-mingcute-chat-1-line" class="mt-0.5 size-5 shrink-0 text-dimmed" />
          <span>Click anything on a page and leave a comment.</span>
        </li>
        <li class="flex gap-3">
          <Icon name="i-mingcute-group-2-line" class="mt-0.5 size-5 shrink-0 text-dimmed" />
          <span>On shared reviews, your team can see and reply to your comments.</span>
        </li>
        <li class="flex gap-3">
          <Icon name="i-mingcute-folder-line" class="mt-0.5 size-5 shrink-0 text-dimmed" />
          <span>Your Drop saves comments, with screenshots when available.</span>
        </li>
      </ul>
      <PillSketch />
    </section>

    <section v-else-if="step === 2" class="flex flex-col gap-4" data-step="where">
      <div class="flex flex-col gap-2">
        <h1 ref="heading" tabindex="-1" class="text-xl font-semibold text-highlighted outline-none">
          Where is your Drop?
        </h1>
        <p class="text-muted">
          Choose the address you use to sign in. If your team sent you a Drop link, use the address from that link.
        </p>
      </div>
      <DropAddress v-model:choice="choice" :state="state" />
    </section>

    <section v-else-if="!finished" class="flex flex-col gap-4" data-step="connect">
      <div class="flex flex-col gap-2">
        <h1 ref="heading" tabindex="-1" class="text-xl font-semibold text-highlighted outline-none">
          Connect to your Drop
        </h1>
        <p class="text-muted">Save comments as yourself on <span class="font-mono break-all">{{ host }}</span>.</p>
      </div>
      <ol class="flex flex-col gap-4" aria-live="polite">
        <li class="flex gap-3">
          <Icon v-if="siteAccess" name="i-mingcute-check-circle-line" class="mt-0.5 size-5 shrink-0 text-success" />
          <Icon v-else name="i-mingcute-world-2-line" class="mt-0.5 size-5 shrink-0 text-muted" />
          <div>
            <p class="font-medium text-highlighted">{{ siteAccess ? "Site access granted" : "Allow site access" }}</p>
            <p class="text-sm text-muted">
              {{
                siteAccess
                  ? "Your browser lets the extension reach this address."
                  : "Choose Allow in your browser so the extension can reach this address."
              }}
            </p>
          </div>
        </li>
        <li class="flex gap-3">
          <Icon v-if="state?.account" name="i-mingcute-check-circle-line" class="mt-0.5 size-5 shrink-0 text-success" />
          <Icon v-else name="i-mingcute-user-3-line" class="mt-0.5 size-5 shrink-0 text-muted" />
          <div>
            <p class="font-medium text-highlighted">
              {{ state?.account ? "Account connected" : "Connect your account" }}
            </p>
            <p v-if="state?.account" class="text-sm wrap-anywhere text-muted">{{ who }}</p>
            <p v-else class="text-sm text-muted">
              In Drop, sign in if asked and choose Allow to read and save comments.
            </p>
          </div>
        </li>
      </ol>
      <p v-if="back !== undefined" class="text-muted">
        After connecting, you’ll return to your page.<template v-if="!fromPopup">
          Press Send again to post your comment.</template
        >
      </p>
      <p v-else class="text-muted">You can also connect when you send your first comment.</p>
      <ConnectProblem :problem="problem" :detail="detail" :host="host" />
    </section>

    <section v-else class="flex flex-col gap-4" data-step="ready">
      <h1 ref="heading" tabindex="-1" class="text-xl font-semibold text-highlighted outline-none">
        {{ connected ? "You're connected" : "Try Drop without connecting" }}
      </h1>
      <div v-if="connected" class="flex items-center gap-3">
        <UiAvatar :alt="who" size="lg" />
        <div class="min-w-0 flex-1">
          <p class="truncate font-medium text-highlighted" data-testid="account">Connected as {{ who }}</p>
          <p class="text-sm wrap-anywhere text-muted">
            <template v-if="state?.account?.email && state.account.name">{{ state.account.email }} · </template>
            <span class="font-mono">{{ host }}</span>
          </p>
        </div>
        <Icon name="i-mingcute-check-circle-line" class="size-5 shrink-0 text-success" />
      </div>
      <p v-else class="text-muted">You can measure and draw now. Connect when you send your first comment.</p>
      <p v-if="pageGone" role="status">Your original tab is no longer available.</p>
      <p>
        On a page you want to review, click <b class="font-medium">Drop</b>
        <template v-if="pinned"> next to the address bar.</template>
        <template v-else> in the Extensions menu next to the address bar.</template>
        Choose <b class="font-medium">Comments</b>, click an item, write your comment and press
        <b class="font-medium">Send</b>.
      </p>
      <p v-if="keys.length" class="text-muted" data-testid="shortcut">
        Or press
        <span class="inline-flex gap-1 align-middle"><UiKbd v-for="key in keys" :key="key" :value="key" /></span>
        on any page.
      </p>
      <div class="divide-y divide-default">
        <SetupDetails v-if="!isFirefox && !pinned" label="Pin Drop to the toolbar">
          <p class="my-3">In the Extensions menu, click the pin next to Drop.</p>
          <PinSketch />
        </SetupDetails>
        <SetupDetails label="Try an example page">
          <div class="flex flex-col" data-testid="try-pages">
            <a
              v-for="page in TRY_PAGES"
              :key="page.url"
              :href="page.url"
              class="flex items-center gap-3 rounded-md p-3 transition-colors hover:bg-muted active:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
              @click.prevent="tryIt(page.url)"
            >
              <Icon :name="page.icon" class="size-5 shrink-0 text-muted" />
              <span class="min-w-0 flex-1">
                <span class="block truncate font-medium text-highlighted">{{ page.label }}</span>
                <span class="block truncate text-sm text-muted">{{ page.detail }}</span>
              </span>
              <Icon
                :name="tried === page.url ? 'i-mingcute-check-line' : 'i-mingcute-arrow-right-up-line'"
                class="size-4 shrink-0 text-dimmed"
              />
            </a>
          </div>
          <p v-if="tried" class="text-sm text-muted" role="status">Opened in a new tab</p>
        </SetupDetails>
      </div>
      <ConnectProblem :problem="problem" :detail="detail" :host="host" />
    </section>

    <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>
    <footer class="flex flex-wrap items-center justify-between gap-2">
      <UiButton
        v-if="step > 1 && !finished"
        variant="ghost"
        icon="i-mingcute-left-line"
        :label="step === STEPS ? 'Change address' : 'Back'"
        :disabled="connecting || !!busy"
        @click="step--"
      />

      <UiButton
        v-if="step === 1"
        class="ml-auto"
        label="Get started"
        trailing-icon="i-mingcute-arrow-right-line"
        @click="step = 2"
      />
      <UiButton
        v-else-if="step === 2"
        label="Continue"
        :disabled="!choice"
        :loading="busy === 'deployment.set' || busy === 'deployment.reset'"
        @click="saveDrop"
      />
      <template v-else-if="finished">
        <UiButton v-if="!connected" variant="ghost" label="Connect" :loading="connecting" @click="connectAccount" />
        <UiButton class="ml-auto" label="Done" :disabled="connecting" @click="finish" />
      </template>
      <span v-else class="ml-auto flex gap-2">
        <UiButton
          variant="ghost"
          :label="back === undefined ? 'Skip for now' : 'Cancel'"
          :disabled="connecting"
          @click="back === undefined ? (skipped = true) : finish()"
        />
        <UiButton label="Connect" :loading="connecting" :disabled="!state" @click="connectAccount" />
      </span>
    </footer>
  </main>
</template>
