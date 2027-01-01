<script setup lang="ts">
import UiInput from "../../../../app/components/ui/Input.vue"
import UiButton from "../../../../app/components/ui/Button.vue"

import { computed, onMounted, ref, watch } from "vue"
import { browser } from "wxt/browser"
import DropMark from "../../../../app/components/DropMark.vue"
import AccountLink from "../../components/AccountLink.vue"
import DropAddress, { type DropChoice } from "../../components/DropAddress.vue"
import DropSelect from "../../components/DropSelect.vue"
import HandChoice from "../../components/HandChoice.vue"
import KeptSites from "../../components/KeptSites.vue"
import type { Hand } from "../../lib/messages"
import SetupDetails from "../../components/SetupDetails.vue"
import { ruleAddress } from "../../lib/destinations"
import { isBeta, releaseOrigin, setHand, useBackground } from "../../lib/page"

const { state, error, busy, act } = useBackground()
const choice = ref<DropChoice>()
const hand = ref<Hand>("press")
const handDenied = ref(false)
const version = browser.runtime.getManifest().version

onMounted(() => act("state.get", {}))

watch(
  () => state.value?.hand,
  (current) => {
    if (current) hand.value = current
  },
)
watch(hand, (next) => {
  if (next === "everywhere") handDenied.value = false
})

const newAddress = ref("")
const newDrop = ref("")
const key = computed(() => ruleAddress(newAddress.value))
const wholeSite = computed(() => key.value && key.value === new URL(key.value).origin)
const rules = computed(() => Object.entries(state.value?.rules ?? {}))
const known = computed(() => state.value?.drops.some(({ drop }) => drop === choice.value?.drop))
const ruleError = ref("")

watch(
  () => state.value?.drops,
  (drops) => {
    if (drops && !drops.some(({ drop }) => drop === newDrop.value)) newDrop.value = drops[1]?.drop ?? ""
  },
)

async function addDrop() {
  const drop = choice.value?.drop
  if (drop && (await act("deployment.add", { drop }))) {
    choice.value = undefined
    newDrop.value = drop
  }
}

async function removeDrop(drop: string) {
  if (await act("deployment.remove", { drop })) await releaseOrigin(drop, state.value)
}

async function saveRule() {
  if (!key.value) {
    ruleError.value = "Enter an HTTPS site or page, or a domain like *.example.org."
    return
  }
  if (await act("rule.set", { address: key.value, drop: newDrop.value })) newAddress.value = ""
}

async function saveHand() {
  handDenied.value = false
  if ((await setHand(hand.value, state.value?.hand, act)) !== "denied") return
  handDenied.value = true
  hand.value = "press"
}

async function removeSite(origin: string) {
  if (await act("site.keep", { origin, keep: false })) await releaseOrigin(origin, state.value)
}
</script>

<template>
  <main class="mx-auto flex max-w-xl flex-col gap-6 px-6 py-10 text-sm text-pretty">
    <header class="flex items-center gap-2 border-b border-default pb-4 text-highlighted">
      <DropMark class="h-4 w-7" />
      <h1 class="font-semibold">Drop settings</h1>
      <span class="ml-auto font-mono text-xs text-muted">v{{ version }}</span>
    </header>

    <template v-if="state">
      <section class="flex flex-col gap-3" aria-labelledby="account-heading">
        <h2 id="account-heading" class="label-mono">Drops</h2>
        <div v-for="(item, index) in state.drops" :key="item.drop" class="flex flex-col gap-2">
          <AccountLink
            :state="{ ...state, ...item, account: item.account }"
            unlink
            :busy="busy === 'link.remove'"
            @state="(next) => (state = next)"
            @unlink="act('link.remove', { drop: item.drop })"
          />
          <div v-if="state.drops.length > 1" class="flex items-center gap-2 pl-11">
            <span v-if="index === 0" class="text-xs text-muted">Default for sites without a rule</span>
            <template v-else>
              <UiButton
                variant="link"
                size="sm"
                label="Make default"
                @click="act('deployment.set', { drop: item.drop })"
              />
              <UiButton
                v-if="!item.account && !rules.some(([, drop]) => drop === item.drop)"
                variant="ghost"
                size="sm"
                label="Remove"
                @click="removeDrop(item.drop)"
              />
            </template>
          </div>
        </div>
        <SetupDetails :key="state.drops.length" label="Add another Drop">
          <DropAddress v-model:choice="choice" :state="state" adding />
          <p v-if="known" class="mt-2 text-muted">This Drop is already in your list.</p>
          <UiButton
            v-else-if="choice"
            class="mt-3"
            label="Add Drop"
            :loading="busy === 'deployment.add'"
            @click="addDrop"
          />
        </SetupDetails>
      </section>

      <section class="flex flex-col gap-3 border-t border-default pt-6" aria-labelledby="rules-heading">
        <h2 id="rules-heading" class="text-sm font-medium text-highlighted">Where comments go</h2>
        <p v-if="state.drops.length === 1" class="text-muted">
          Add another Drop to choose where comments go for a site or page.
        </p>
        <template v-else>
          <p class="text-muted">
            A page rule takes priority over its site. You can also choose a Drop from the toolbar button.
          </p>
          <ul v-if="rules.length" class="divide-y divide-default">
            <li v-for="[address, drop] in rules" :key="address" class="flex items-center gap-2 py-2">
              <span class="min-w-0 flex-1 font-mono text-xs wrap-anywhere">{{
                address.replace(/^https:\/\//, "")
              }}</span>
              <DropSelect
                class="max-w-1/2"
                :aria-label="`Drop for ${address}`"
                :drops="state.drops"
                :model-value="drop"
                @update:model-value="(next) => act('rule.set', { address, drop: next })"
              />
              <UiButton
                variant="ghost"
                icon="i-mingcute-delete-2-line"
                :aria-label="`Remove rule for ${address}`"
                @click="act('rule.set', { address })"
              />
            </li>
          </ul>
          <form class="flex flex-col gap-2" @submit.prevent="saveRule">
            <label for="rule-address" class="font-medium text-highlighted">Domain or page URL</label>
            <div class="flex flex-wrap gap-2">
              <UiInput
                id="rule-address"
                v-model="newAddress"
                class="min-w-44 flex-1"
                placeholder="tickets.example.org"
                spellcheck="false"
                autocomplete="off"
                required
                aria-describedby="rule-hint"
                :aria-invalid="!!ruleError"
                @update:model-value="ruleError = ''"
              />
              <DropSelect v-model="newDrop" class="max-w-48" aria-label="Send comments to" :drops="state.drops" />
              <UiButton
                type="submit"
                :label="key && state.rules[key] ? 'Update rule' : 'Add rule'"
                :loading="busy === 'rule.set'"
              />
            </div>
            <div id="rule-hint" class="text-xs text-muted wrap-anywhere" aria-live="polite">
              <span v-if="ruleError" class="text-error" role="alert">{{ ruleError }}</span>
              <span v-else-if="key">{{ wholeSite ? "Whole site" : "Only this page" }} · {{ key }}</span>
              <span v-else>Use a domain for the whole site, *.example.org for subdomains or a path for one page.</span>
            </div>
          </form>
        </template>
      </section>

      <section class="flex flex-col gap-2 border-t border-default pt-6" aria-labelledby="hand-heading">
        <h2 id="hand-heading" class="text-sm font-medium text-highlighted">Show the Drop hand</h2>
        <HandChoice v-model:choice="hand" :current="state.hand" :denied="handDenied" />
        <div v-if="hand !== state.hand">
          <UiButton label="Save" :loading="busy === 'hand.set'" @click="saveHand" />
        </div>
      </section>

      <section class="flex flex-col gap-2 border-t border-default pt-6" aria-labelledby="sites-heading">
        <h2 id="sites-heading" class="label-mono">Saved sites</h2>
        <KeptSites :sites="state.kept" :busy="busy === 'site.keep'" @remove="removeSite" />
      </section>
    </template>
    <p v-if="error" class="text-sm text-error" role="alert">{{ error }}</p>

    <footer v-if="isBeta(version)" class="flex flex-col gap-1 border-t border-default pt-6 text-sm text-muted">
      <p data-testid="beta">
        You're on the beta. It updates more often and may break. Install Drop from your browser's store to leave it.
      </p>
    </footer>
  </main>
</template>
