<script setup lang="ts">
import DropMark from "../../../../app/components/DropMark.vue"
import UiAvatar from "../../../../app/components/ui/Avatar.vue"
import UiButton from "../../../../app/components/ui/Button.vue"
import UiSwitch from "../../../../app/components/ui/Switch.vue"

import { computed, onMounted, onScopeDispose, ref, watch } from "vue"
import { browser } from "wxt/browser"
import DropSelect from "../../components/DropSelect.vue"
import { siteAddress } from "../../../../shared/review"
import { pageComment } from "../../lib/native-comment"
import { MAX_PAGES } from "../../lib/crawl"
import { send, type InjectResult } from "../../lib/messages"
import { dropTitle, hostOf, useBackground, useSiteAccess } from "../../lib/page"
import { originPattern } from "../../lib/deployment"
import { allowOrigin, isFirefox } from "../../lib/permissions"

const { state, error, busy, act } = useBackground()
const siteAccess = useSiteAccess(state)
const tabId = ref<number>()
const native = ref(false)
const injected = ref<InjectResult>()

onMounted(async () => {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true })
  tabId.value = tab?.id
  if (tab?.id !== undefined) injected.value = await send("tab.inject", { tabId: tab.id }).catch(() => undefined)
  await act("state.get", tabId.value === undefined ? {} : { tabId: tabId.value })
  if (tabId.value !== undefined && (site.value?.blocked === "own" || site.value?.blocked === "drop"))
    native.value = await pageComment(tabId.value, false)
})

const changed = ref(false)
function refreshCapture(changes: object, area: string) {
  if (area === "session" && tabId.value !== undefined && Object.hasOwn(changes, `capture:${tabId.value}`))
    changed.value = true
}
watch([busy, changed], () => {
  if (busy.value || !changed.value) return
  changed.value = false
  void act("state.get", { tabId: tabId.value })
})
browser.storage.onChanged.addListener(refreshCapture)
onScopeDispose(() => browser.storage.onChanged.removeListener(refreshCapture))

const site = computed(() => state.value?.site)
const siteHost = computed(() => (site.value ? hostOf(site.value.origin) : undefined))
const title = computed(() =>
  site.value?.blocked === "drop" && state.value ? dropTitle(state.value.drop) : (siteHost.value ?? "Drop"),
)
const siteNote = computed(() => {
  if (site.value?.blocked === "unsupported" || (!site.value && injected.value)) return "Drop can't run on this page."
  if (injected.value && !injected.value.ok && injected.value.reason === "failed") return injected.value.error
  return undefined
})
const everywhere = computed(() => state.value?.hand === "everywhere")
const who = computed(() => state.value?.account?.name ?? state.value?.account?.email ?? "Your account")

function connect() {
  const url = new URL(browser.runtime.getURL("/welcome.html"))
  url.searchParams.set("from", "popup")
  if (tabId.value !== undefined) url.searchParams.set("back", String(tabId.value))
  return browser.tabs.create({ url: url.href })
}

async function setKept(on: boolean) {
  const origin = site.value?.origin
  if (!origin) return
  if (on && isFirefox) await allowOrigin(origin)
  return act("site.keep", { origin, keep: on, ...(tabId.value === undefined ? {} : { tabId: tabId.value }) })
}

function setRule(address: string, drop: string) {
  return act("rule.set", { address, drop, tabId: tabId.value })
}

const opening = ref(false)
async function addComment() {
  if (tabId.value === undefined) return
  opening.value = true
  const opened = native.value
    ? await pageComment(tabId.value, true)
    : await browser.tabs.sendMessage(tabId.value, { type: "pill.comment" }, { frameId: 0 }).catch(() => false)
  opening.value = false
  if (opened) window.close()
  else error.value = "Couldn't open comments. Reload the page and try again."
}

const depth = ref(0)
const capture = computed(() => state.value?.capture)
const canCapture = computed(
  () =>
    state.value?.account?.email &&
    siteAccess.value &&
    site.value &&
    site.value.blocked !== "unsupported" &&
    (!capture.value || (site.value.origin === capture.value.origin && state.value.drop === capture.value.drop)),
)

const missing = computed(() => {
  const sites = capture.value?.missing ?? []
  const count = sites.reduce((sum, from) => sum + from.count, 0)
  return {
    count,
    from: sites.length === 1 ? hostOf(sites[0]!.origin) : `${sites.length} sites`,
    elsewhere: sites.filter(({ origin }) => origin !== capture.value?.origin),
  }
})

async function getMissing() {
  const sites = missing.value.elsewhere
  if (tabId.value === undefined) return
  if (!(await browser.permissions.request({ origins: sites.map(({ origin }) => originPattern(origin)) }))) {
    error.value = "Allow access to get the missing files."
    return
  }
  const temporary = sites.filter(({ granted }) => !granted).map(({ origin }) => origin)
  await act("capture.recover", { tabId: tabId.value, temporary })
}

async function showProgress() {
  if (tabId.value === undefined) return
  try {
    await browser.scripting.executeScript({ target: { tabId: tabId.value }, files: ["/content-scripts/capture.js"] })
    window.close()
  } catch {
    error.value = "Couldn't show progress on this page. Your screens are still here."
  }
}

async function addScreen() {
  if (!site.value || tabId.value === undefined || !state.value) return
  const { origin, granted, design } = site.value
  const levels = capture.value || design ? 0 : depth.value
  const temporary = (levels > 0 || (design !== undefined && design !== origin)) && !granted
  if (temporary && !(await allowOrigin(design ?? origin))) {
    error.value = design
      ? "Allow access to the design to capture it."
      : "Allow site access to follow links, or choose Current screen."
    return
  }
  if (
    await act("capture.add", { tabId: tabId.value, origin, drop: state.value.drop, depth: levels, temporary, design })
  )
    await showProgress()
}

const openOptions = () => browser.runtime.openOptionsPage()
</script>

<template>
  <main class="flex w-80 flex-col text-sm text-pretty">
    <header class="flex items-center gap-3 border-default py-2 pr-2 pl-4 not-last:border-b">
      <DropMark class="h-4 w-7 shrink-0" />
      <h1 class="min-w-0 flex-1 truncate font-medium text-highlighted" :title="siteHost" data-testid="site">
        {{ title }}
      </h1>
      <UiButton variant="ghost" icon="i-mingcute-settings-3-line" aria-label="Settings" @click="openOptions" />
    </header>
    <template v-if="state">
      <p v-if="siteNote" class="p-4 text-muted">{{ siteNote }}</p>

      <div v-if="state.account && siteAccess === false" class="border-b border-default p-4">
        <UiButton block label="Restore site access" @click="connect" />
      </div>
      <div v-else-if="!state.account" class="border-b border-default p-4">
        <p v-if="!siteNote" class="mb-2 text-muted">
          Connect once to save comments across pages and copy them together.
        </p>
        <UiButton block label="Connect to Drop" @click="connect" />
      </div>

      <div
        v-if="site && (native || (state.account && siteAccess && !site.blocked && injected?.ok))"
        class="grid gap-2 border-b border-default p-4"
      >
        <template v-if="native || siteAddress(site.origin)">
          <UiButton block label="Add comment" :loading="opening" @click="addComment" />
          <p v-if="!native" class="text-xs text-muted">
            Click or drag on the page. When you're done, choose Copy comments on the toolbar to paste this site's
            feedback into your agent.
          </p>
        </template>
        <p v-else class="text-muted">Comments need HTTPS or localhost.</p>
      </div>

      <fieldset
        v-if="site && !site.blocked && state.drops.length > 1"
        :disabled="busy === 'rule.set'"
        class="border-b border-default p-4"
      >
        <legend class="float-left mb-3 w-full text-sm font-medium text-highlighted">Send comments to</legend>
        <div class="clear-both grid grid-cols-[auto_1fr] items-center gap-2">
          <label for="site-drop">This site</label>
          <DropSelect
            id="site-drop"
            :drops="state.drops"
            :inherit="site.pattern ? `Use ${hostOf(site.pattern)}` : 'Use default'"
            :model-value="state.rules[site.origin] ?? ''"
            @update:model-value="setRule(site.origin, $event)"
          />
          <label for="page-drop">This page</label>
          <DropSelect
            id="page-drop"
            :drops="state.drops"
            inherit="Use site setting"
            :model-value="state.rules[site.page] ?? ''"
            @update:model-value="setRule(site.page, $event)"
          />
        </div>
      </fieldset>

      <section v-if="tabId !== undefined && (canCapture || capture)" class="grid gap-2 border-b border-default p-4">
        <template v-if="capture">
          <div class="flex items-center justify-between gap-2">
            <span class="font-medium text-highlighted" role="status">
              {{ capture.titles.length }} {{ capture.titles.length === 1 ? "screen" : "screens" }} captured
            </span>
            <UiButton
              v-if="canCapture"
              variant="ghost"
              label="Show progress"
              :disabled="!!busy"
              @click="showProgress"
            />
          </div>
          <p v-if="capture.error" class="text-error" role="alert">{{ capture.error }}</p>
          <template v-if="missing.count">
            <p class="wrap-anywhere">
              {{ missing.count }} {{ missing.count === 1 ? "file" : "files" }} from {{ missing.from }}
              {{ missing.count === 1 ? "is" : "are" }} missing.
            </p>
            <UiButton
              v-if="missing.elsewhere.length && !capture.running"
              block
              variant="outline"
              label="Get missing files"
              :disabled="!!busy"
              :loading="busy === 'capture.recover'"
              @click="getMissing"
            />
          </template>
          <p class="text-xs text-muted">
            Save a new private design to {{ hostOf(capture.drop) }}. Visible personal data is included.
          </p>
          <UiButton
            v-if="capture.running"
            block
            label="Stop exploring"
            :disabled="!!busy"
            @click="act('capture.stop', { tabId })"
          />
          <UiButton
            v-else-if="canCapture"
            block
            label="Save private drop"
            :disabled="!!busy"
            :loading="busy === 'capture.save'"
            @click="act('capture.save', { tabId, count: capture.titles.length })"
          />
          <p v-else class="text-muted">Return to {{ hostOf(capture.origin) }} and the original Drop account to save.</p>
          <div class="flex gap-2">
            <UiButton
              v-if="canCapture && !capture.running"
              class="flex-1"
              variant="outline"
              label="Add this screen"
              :disabled="!!busy"
              :loading="busy === 'capture.add'"
              @click="addScreen"
            />
            <UiButton variant="ghost" label="Discard" :disabled="!!busy" @click="act('capture.discard', { tabId })" />
          </div>
        </template>
        <details v-else>
          <summary class="cursor-pointer font-medium text-highlighted">Capture as design</summary>
          <div class="mt-3 grid gap-2">
            <label v-if="!site?.design" class="flex items-center justify-between gap-2">
              Follow links
              <select
                v-model="depth"
                class="h-9 rounded-md bg-default px-2 text-highlighted ring ring-accented ring-inset"
              >
                <option :value="MAX_PAGES">All pages</option>
                <option :value="0">Current screen</option>
                <option v-for="level in 4" :key="level" :value="level">
                  {{ level }} {{ level === 1 ? "level" : "levels" }}
                </option>
              </select>
            </label>
            <UiButton
              block
              :label="depth ? 'Capture linked pages' : 'Capture current screen'"
              variant="outline"
              :disabled="!!busy"
              :loading="busy === 'capture.add'"
              @click="addScreen"
            />
            <p class="text-xs text-muted">
              <template v-if="depth"
                >Visit up to {{ MAX_PAGES }} pages on {{ siteHost }} in background tabs. One copy per path.</template
              >
              Captures can include personal data. Review before saving privately.
            </p>
          </div>
        </details>
      </section>

      <UiSwitch
        v-if="site && !site.blocked"
        class="flex-row-reverse justify-between gap-3 p-4"
        :model-value="everywhere || site.kept"
        label="On this site"
        :description="
          everywhere ? 'The hand is on every page. Change this in Settings.' : 'Show the Drop hand on every visit'
        "
        :disabled="everywhere"
        :loading="busy === 'site.keep'"
        @update:model-value="setKept"
      />

      <footer class="flex items-center gap-3 border-t border-default bg-muted px-4 py-3">
        <template v-if="state.account">
          <UiAvatar :alt="who" size="sm" />
          <div class="min-w-0 flex-1">
            <p class="truncate text-sm text-highlighted" data-testid="account">{{ who }}</p>
            <p class="truncate font-mono text-xs text-muted">{{ hostOf(state.drop) }}</p>
          </div>
        </template>
        <p v-else class="flex-1 text-sm text-muted">
          Not connected · <span class="font-mono text-xs wrap-anywhere">{{ hostOf(state.drop) }}</span>
        </p>
      </footer>
    </template>
    <p v-if="error" class="p-4 text-sm text-error" role="alert">{{ error }}</p>
  </main>
</template>
