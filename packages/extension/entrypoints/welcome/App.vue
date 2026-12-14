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
import { DEFAULT_DROP, hostOf, shortcutKeys, useBackground, useConnect } from "../../lib/page"
import { isFirefox } from "../../lib/permissions"

const STEPS = 4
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
const step = ref(fromPopup || back !== undefined ? 3 : 1)
const heading = useTemplateRef<HTMLElement>("heading")
const choice = ref<DropChoice>()
const pinned = ref(false)
const keys = ref<string[]>([])
const tried = ref<string>()

onMounted(async () => {
  await act("state.get", {})
  keys.value = await shortcutKeys()
})

const connected = computed(() => !!state.value?.account && siteAccess.value)

watch([step, connected], async () => {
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
  if (await saved) step.value = 3
}

watch(step, async (current) => {
  if (current === 4) {
    const settings = await browser.action.getUserSettings().catch(() => undefined)
    pinned.value = settings?.isOnToolbar ?? false
  }
})

async function backToPage() {
  if (back === undefined) return
  await browser.tabs.update(back, { active: true }).catch(() => undefined)
  const own = await browser.tabs.getCurrent()
  if (own?.id !== undefined) await browser.tabs.remove(own.id)
}

function tryIt(url: string) {
  tried.value = url
  return browser.tabs.create({ url })
}
</script>

<template>
  <header class="fixed top-6 left-6 flex items-center gap-2 text-highlighted">
    <DropMark class="h-4 w-7" />
    <span class="font-semibold">Drop</span>
  </header>
  <main class="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-6 py-20 text-base">
    <div class="flex gap-1.5" aria-hidden="true">
      <span
        v-for="n in STEPS"
        :key="n"
        class="h-1 flex-1 rounded-full transition-colors duration-200"
        :class="n <= step ? 'bg-inverted' : 'bg-accented'"
      />
    </div>
    <p class="mt-4 font-mono text-xs text-dimmed" data-testid="step">Step {{ step }} of {{ STEPS }}</p>

    <section v-if="step === 1" class="mt-2 flex flex-col gap-6" data-step="what">
      <h1 ref="heading" tabindex="-1" class="text-2xl font-semibold text-balance text-highlighted outline-none">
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

    <section v-else-if="step === 2" class="mt-2 flex flex-col gap-6" data-step="where">
      <div class="flex flex-col gap-2">
        <h1 ref="heading" tabindex="-1" class="text-2xl font-semibold text-highlighted outline-none">
          Where is your Drop?
        </h1>
        <p class="text-muted">
          Choose the address you use to sign in. If your team sent you a Drop link, use the address from that link.
        </p>
      </div>
      <DropAddress v-model:choice="choice" :state="state" />
      <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>
    </section>

    <section v-else-if="step === 3 && connected" class="mt-2 flex flex-col gap-6" data-step="connected">
      <div class="flex flex-col gap-2">
        <h1 ref="heading" tabindex="-1" class="text-2xl font-semibold text-highlighted outline-none">
          You're connected
        </h1>
        <p class="text-muted">
          Notes you write in this browser go to your Drop.<template v-if="back !== undefined && !fromPopup">
            Go back to your page and press Send again.</template
          >
        </p>
      </div>
      <div class="flex items-center gap-3 rounded-lg border border-default p-4">
        <UiAvatar :alt="who" size="lg" />
        <div class="min-w-0 flex-1">
          <p class="truncate font-medium text-highlighted" data-testid="account">Connected as {{ who }}</p>
          <p class="truncate text-sm text-muted">
            <template v-if="state?.account?.email && state.account.name">{{ state.account.email }} · </template>
            <span class="font-mono">{{ host }}</span>
          </p>
        </div>
        <Icon name="i-mingcute-check-circle-line" class="size-5 shrink-0 text-success" />
      </div>
    </section>

    <section v-else-if="step === 3" class="mt-2 flex flex-col gap-6" data-step="connect">
      <div class="flex flex-col gap-2">
        <h1 ref="heading" tabindex="-1" class="text-2xl font-semibold text-highlighted outline-none">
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
            <p v-if="state?.account" class="text-sm text-muted">{{ who }}</p>
            <p v-else class="text-sm text-muted">
              In Drop, sign in if asked and choose Allow to read and save comments.
            </p>
          </div>
        </li>
      </ol>
      <p class="text-sm text-dimmed">Not now? Drop asks when you send your first comment.</p>
      <ConnectProblem :problem="problem" :detail="detail" :host="host" />
    </section>

    <section v-else class="mt-2 flex flex-col gap-6" data-step="try">
      <div class="flex flex-col gap-2">
        <h1 ref="heading" tabindex="-1" class="text-2xl font-semibold text-highlighted outline-none">Try it</h1>
        <p class="text-muted">Open a page below or use a site you want to review.</p>
      </div>
      <ol class="flex flex-col gap-3">
        <li class="flex items-baseline gap-3">
          <span class="grid size-6 shrink-0 place-items-center rounded-full bg-elevated font-mono text-xs">1</span>
          <span>
            Click <DropMark class="inline h-3 w-5" /> <b class="font-medium">Drop</b>
            <template v-if="pinned"> next to the address bar.</template>
            <template v-else>
              in the Extensions menu
              <Icon name="i-mingcute-plugin-2-line" class="inline size-4 align-text-bottom" /> next to the address
              bar.</template
            >
          </span>
        </li>
        <li class="flex items-baseline gap-3">
          <span class="grid size-6 shrink-0 place-items-center rounded-full bg-elevated font-mono text-xs">2</span>
          <span
            >Choose <b class="font-medium">Comments</b> at the bottom of the page, then click what you want to comment
            on.</span
          >
        </li>
        <li class="flex items-baseline gap-3">
          <span class="grid size-6 shrink-0 place-items-center rounded-full bg-elevated font-mono text-xs">3</span>
          <span>Write your comment and press <b class="font-medium">Send</b>.</span>
        </li>
      </ol>
      <details v-if="!isFirefox && !pinned" class="text-sm text-muted">
        <summary class="cursor-pointer">Pin Drop to the toolbar</summary>
        <p class="my-3">In the Extensions menu, click the pin next to Drop.</p>
        <PinSketch />
      </details>
      <p v-if="keys.length" class="text-sm text-muted" data-testid="shortcut">
        Or press
        <span class="inline-flex gap-1 align-middle"><UiKbd v-for="key in keys" :key="key" :value="key" /></span>
        on any page.
      </p>
      <p v-else class="text-sm text-muted" data-testid="shortcut">
        You can set a keyboard shortcut for Drop in your browser's extension settings.
      </p>
      <div class="flex flex-col gap-2" data-testid="try-pages">
        <a
          v-for="page in TRY_PAGES"
          :key="page.url"
          :href="page.url"
          class="flex items-center gap-3 rounded-lg border border-default p-3 transition-colors hover:bg-elevated focus-visible:outline-2 focus-visible:outline-primary"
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
      <div v-if="!connected" class="flex items-center gap-3 rounded-lg bg-elevated p-4 text-sm">
        <Icon name="i-mingcute-information-line" class="size-5 shrink-0 text-muted" />
        <span class="flex-1">Not connected yet. Drop will ask you to connect when you send your comment.</span>
        <UiButton variant="outline" size="sm" label="Connect" :loading="connecting" @click="connect" />
      </div>
      <ConnectProblem :problem="problem" :detail="detail" :host="host" />
    </section>

    <footer class="mt-10 flex items-center justify-between gap-3">
      <UiButton
        v-if="step > 1"
        variant="ghost"
        icon="i-mingcute-left-line"
        label="Back"
        :disabled="connecting"
        @click="step--"
      />
      <span v-else />
      <UiButton v-if="step === 1" label="Get started" trailing-icon="i-mingcute-arrow-right-line" @click="step = 2" />
      <UiButton
        v-else-if="step === 2"
        label="Continue"
        :disabled="!choice"
        :loading="busy === 'deployment.set' || busy === 'deployment.reset'"
        @click="saveDrop"
      />
      <UiButton
        v-else-if="step === 3 && connected && back !== undefined"
        label="Back to your page"
        trailing-icon="i-mingcute-arrow-right-line"
        @click="backToPage"
      />
      <UiButton v-else-if="step === 3 && connected" label="Continue" @click="step = 4" />
      <span v-else-if="step === 3" class="flex gap-2">
        <UiButton variant="ghost" label="Skip for now" :disabled="connecting" @click="step = 4" />
        <UiButton label="Connect" :loading="connecting" @click="connect" />
      </span>
      <p v-else-if="tried" class="flex items-center gap-2 text-sm text-muted" role="status">
        <Icon name="i-mingcute-check-line" class="size-4" />Opened in a new tab
      </p>
    </footer>
  </main>
</template>
