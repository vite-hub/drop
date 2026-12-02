<script setup lang="ts">
import type { DropDecision, DropPick } from "#shared/types"

const props = defineProps<{
  decisions: DropDecision[]
  picks: (DropPick | null)[]
  busy?: boolean
  readonly?: boolean
}>()
const emit = defineEmits<{ answer: [index: number, value: DecisionAnswer | null] }>()
const collapsed = defineModel<boolean>("collapsed", { default: false })
const shown = defineModel<number>("shown", { default: 0 })

const index = computed(() => Math.min(Math.max(shown.value, 0), props.decisions.length - 1))
const decision = computed(() => props.decisions[index.value]!)
const pick = computed(() => props.picks[index.value] ?? null)
const several = computed(() => props.decisions.length > 1)
const answeredCount = computed(() => props.decisions.filter((_, at) => props.picks[at]).length)

const chosen = (option: number) => pick.value?.choices.some((choice) => choice.option === option) ?? false
const answered = computed(() =>
  [
    ...(pick.value?.choices ?? []).map((choice) => String(choice.option + 1)),
    ...(pick.value?.text ? ["Other"] : []),
  ].join(", "),
)
const tab = computed(() =>
  several.value
    ? { text: "Questions", detail: `${answeredCount.value}/${props.decisions.length}` }
    : { text: "Question", detail: answered.value },
)
const tabLabel = computed(() =>
  several.value
    ? `Questions: ${answeredCount.value} of ${props.decisions.length} answered`
    : `Question: ${decision.value.question}${answered.value ? ` · answered ${answered.value}` : ""}`,
)

const drafts = reactive(new Map<number, string>())
const draft = computed({
  get: () => drafts.get(index.value) ?? pick.value?.text ?? "",
  set: (text: string) => {
    if (text === (pick.value?.text ?? "")) drafts.delete(index.value)
    else drafts.set(index.value, text)
  },
})
watch(
  () => [props.picks, props.busy] as const,
  ([picks, busy]) => {
    if (busy) return
    for (const [at, text] of drafts) if (text.trim() === (picks[at]?.text ?? "")) drafts.delete(at)
  },
)
const changed = computed(() => draft.value.trim() !== (pick.value?.text ?? ""))
function choose(option: number) {
  if (props.busy || props.readonly) return
  emit("answer", index.value, toggleOption(decision.value, pick.value, option))
}
function write() {
  if (props.busy || props.readonly || !changed.value) return
  emit("answer", index.value, writeAnswer(decision.value, pick.value, draft.value))
}
const root = useTemplateRef<HTMLElement>("root")
watch(collapsed, () => {
  if (!root.value?.contains(document.activeElement)) return
  void nextTick(() => root.value?.querySelector<HTMLElement>("button")?.focus())
})
function step(by: number) {
  shown.value = Math.min(Math.max(index.value + by, 0), props.decisions.length - 1)
}
</script>

<template>
  <section
    ref="root"
    :aria-label="several ? 'Decisions' : 'Decision'"
    class="decision pointer-events-auto relative flex w-full max-w-md flex-col overflow-hidden"
    :class="
      collapsed
        ? 'decision-tab shrink-0 border border-b-0 border-default bg-default'
        : 'min-h-24 rounded-[12px] bg-default shadow-md ring ring-default'
    "
    data-decision
    :data-collapsed="collapsed || undefined"
  >
    <button
      v-if="collapsed"
      aria-expanded="false"
      :aria-label="tabLabel"
      class="flex h-6 w-full min-w-0 shrink-0 items-center gap-1 px-2.5 text-left text-[11px] text-muted outline-none hover:text-toned focus-visible:ring-2 focus-visible:ring-inverted focus-visible:ring-inset"
      :title="several ? undefined : decision.question"
      type="button"
      @click="collapsed = false"
    >
      <span class="font-medium">{{ tab.text }}</span>
      <span v-if="tab.detail" class="tabular-nums">· {{ tab.detail }}</span>
      <UIcon class="size-3.5 shrink-0 rotate-180" name="i-mingcute-down-line" />
    </button>
    <div v-else class="flex h-10 shrink-0 items-center pr-1.5">
      <button
        aria-expanded="true"
        class="flex h-full min-w-0 flex-1 items-center pl-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-inverted focus-visible:ring-inset"
        type="button"
        @click="collapsed = true"
      >
        <span class="min-w-0 flex-1 truncate text-sm">
          <span class="font-medium text-highlighted">{{ decision.question }}</span>
          <span v-if="decision.multiple" class="text-muted"> · Multiple</span>
        </span>
      </button>
      <div v-if="several" class="flex shrink-0 items-center text-xs text-muted tabular-nums">
        <UButton
          aria-label="Previous question"
          class="disabled:opacity-30"
          color="neutral"
          :disabled="index === 0"
          icon="i-mingcute-left-line"
          size="xs"
          variant="ghost"
          @click="step(-1)"
        />
        <span :aria-label="`Question ${index + 1} of ${decisions.length}`" class="min-w-7 text-center"
          >{{ index + 1 }}/{{ decisions.length }}</span
        >
        <UButton
          aria-label="Next question"
          class="disabled:opacity-30"
          color="neutral"
          :disabled="index === decisions.length - 1"
          icon="i-mingcute-right-line"
          size="xs"
          variant="ghost"
          @click="step(1)"
        />
      </div>
      <UButton
        aria-label="Fold"
        color="neutral"
        icon="i-mingcute-down-line"
        size="xs"
        tabindex="-1"
        variant="ghost"
        @click="collapsed = true"
      />
    </div>
    <div class="decision-body min-h-0" :inert="collapsed">
      <div class="min-h-0 overflow-y-auto overscroll-contain" :class="collapsed && 'overflow-hidden'">
        <ol class="flex flex-col gap-1 border-t border-default p-1.5">
          <li v-for="(option, at) in decision.options" :key="`${index}-${at}`">
            <button
              :aria-keyshortcuts="readonly ? undefined : String(at + 1)"
              :aria-pressed="chosen(at)"
              class="option flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-inverted aria-pressed:bg-accented/70"
              :disabled="busy || readonly"
              type="button"
              @click="choose(at)"
              @keydown.enter.space="$event.repeat && $event.preventDefault()"
            >
              <span
                class="mt-px grid size-5 shrink-0 place-items-center text-xs font-semibold tabular-nums ring-1 ring-default ring-inset"
                :class="[
                  chosen(at) ? 'bg-inverted text-inverted ring-0' : 'text-muted',
                  decision.multiple ? 'rounded-md' : 'rounded-full',
                ]"
              >
                <UIcon v-if="chosen(at)" class="size-3.5" name="i-mingcute-check-line" />
                <template v-else>{{ at + 1 }}</template>
              </span>
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-medium text-highlighted">{{ option.title }}</span>
                <span v-if="option.detail" class="block text-xs text-muted">{{ option.detail }}</span>
              </span>
            </button>
          </li>
          <li>
            <form
              class="flex items-center gap-2.5 rounded-lg px-2 py-1 focus-within:ring-2 focus-within:ring-inverted"
              :class="pick?.text ? 'bg-accented/70' : ''"
              @submit.prevent="write"
            >
              <span
                class="grid size-5 shrink-0 place-items-center ring-1 ring-default ring-inset"
                :class="[
                  pick?.text ? 'bg-inverted text-inverted ring-0' : 'text-muted',
                  decision.multiple ? 'rounded-md' : 'rounded-full',
                ]"
              >
                <UIcon class="size-3" :name="pick?.text ? 'i-mingcute-check-line' : 'i-mingcute-edit-2-line'" />
              </span>
              <input
                v-model="draft"
                aria-label="Your own answer"
                class="h-7 min-w-0 flex-1 bg-transparent text-sm text-highlighted outline-none placeholder:text-dimmed"
                :disabled="busy || readonly"
                maxlength="500"
                placeholder="Write your own answer"
                type="text"
                @keydown.esc.stop="draft = pick?.text ?? ''"
              />
              <UButton
                v-if="changed"
                :aria-label="draft.trim() ? 'Save answer' : 'Remove answer'"
                color="neutral"
                :disabled="busy || readonly"
                icon="i-mingcute-arrow-right-up-line"
                size="xs"
                type="submit"
                variant="ghost"
              />
            </form>
          </li>
        </ol>
      </div>
    </div>
  </section>
</template>

<style scoped>
.decision-body {
  display: grid;
  grid-template-rows: 1fr;
  transition: grid-template-rows 220ms var(--ease-out);
}

[data-collapsed] .decision-body {
  grid-template-rows: 0fr;
}

.decision-tab {
  width: fit-content;
  max-width: min(100%, 28rem);
  z-index: 1;
  margin-bottom: -0.5rem;
  border-radius: 8px 8px 0 0;
}

.decision-tab .decision-body {
  contain: inline-size;
}

.option:active:not(:disabled) {
  scale: 0.99;
}

@media (prefers-reduced-motion: reduce) {
  .decision-body {
    transition: none;
  }
}
</style>
