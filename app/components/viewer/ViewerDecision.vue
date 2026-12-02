<script setup lang="ts">
import type { DropDecision, DropPick } from "#shared/types"

const props = defineProps<{
  decisions: DropDecision[]
  picks: (DropPick | null)[]
  busy?: boolean
  readonly?: boolean
}>()
const emit = defineEmits<{ answer: [question: number, value: DecisionAnswer | null] }>()
const collapsed = defineModel<boolean>("collapsed", { default: false })
const active = defineModel<number>("active", { default: 0 })

const total = computed(() => props.decisions.length)
const decision = computed(() => props.decisions[active.value] ?? props.decisions[0]!)
const pick = computed(() => props.picks[active.value] ?? null)
const done = computed(() => props.picks.filter(Boolean).length)
const chosen = (index: number) => pick.value?.choices.some((choice) => choice.option === index) ?? false
const answered = computed(() =>
  [
    ...(pick.value?.choices ?? []).map((choice) => String(choice.option + 1)),
    ...(pick.value?.text ? ["Other"] : []),
  ].join(", "),
)
const tab = computed(() =>
  total.value > 1
    ? `Questions: ${done.value} of ${total.value} answered`
    : `Question: ${decision.value.question}${answered.value ? ` · answered ${answered.value}` : ""}`,
)
const draft = ref("")
watch([active, () => decision.value.revisedAt, () => pick.value?.text ?? ""], ([, , text]) => (draft.value = text), {
  immediate: true,
})
const changed = computed(() => draft.value.trim() !== (pick.value?.text ?? ""))
function choose(index: number) {
  if (props.busy || props.readonly) return
  emit("answer", active.value, toggleOption(decision.value, pick.value, index))
}
function write() {
  if (props.busy || props.readonly || !changed.value) return
  emit("answer", active.value, writeAnswer(decision.value, pick.value, draft.value))
}
</script>

<template>
  <section
    aria-label="Decision"
    class="decision pointer-events-auto relative flex w-full max-w-md flex-col overflow-hidden"
    :class="
      collapsed
        ? 'decision-tab shrink-0 border border-b-0 border-default bg-default'
        : 'min-h-24 rounded-[12px] bg-default shadow-md ring ring-default'
    "
    data-decision
    :data-collapsed="collapsed || undefined"
  >
    <div class="flex min-w-0 shrink-0 items-center">
      <button
        :aria-expanded="!collapsed"
        :aria-label="collapsed ? tab : undefined"
        class="flex min-w-0 flex-1 items-center text-left outline-none focus-visible:ring-2 focus-visible:ring-inverted focus-visible:ring-inset"
        :class="collapsed ? 'h-6 gap-1 px-2.5 text-[11px] text-muted hover:text-toned' : 'h-10 gap-2 px-3'"
        :title="collapsed ? decision.question : undefined"
        type="button"
        @click="collapsed = !collapsed"
      >
        <template v-if="collapsed">
          <span class="font-medium">{{ total > 1 ? "Questions" : "Question" }}</span>
          <span v-if="total > 1" class="tabular-nums">· {{ done }}/{{ total }}</span>
          <span v-else-if="answered" class="tabular-nums">· {{ answered }}</span>
        </template>
        <span v-else class="min-w-0 flex-1 truncate text-sm">
          <span class="font-medium text-highlighted">{{ decision.question }}</span>
          <span v-if="decision.multiple" class="text-muted"> · Multiple</span>
        </span>
        <UIcon
          class="shrink-0 text-muted transition-transform duration-200 ease-(--ease-out)"
          :class="collapsed ? 'size-3.5 rotate-180' : 'size-4'"
          name="i-mingcute-down-line"
        />
      </button>
      <nav v-if="total > 1 && !collapsed" aria-label="Questions" class="flex shrink-0 items-center pr-1.5">
        <UButton
          aria-label="Previous question"
          color="neutral"
          :disabled="active === 0"
          icon="i-mingcute-left-line"
          size="xs"
          variant="ghost"
          @click="active--"
        />
        <span aria-live="polite" class="min-w-8 text-center text-xs text-muted tabular-nums">
          {{ active + 1 }}/{{ total }}
        </span>
        <UButton
          aria-label="Next question"
          color="neutral"
          :disabled="active === total - 1"
          icon="i-mingcute-right-line"
          size="xs"
          variant="ghost"
          @click="active++"
        />
      </nav>
    </div>
    <div class="decision-body min-h-0" :inert="collapsed">
      <div class="min-h-0 overflow-y-auto overscroll-contain" :class="collapsed && 'overflow-hidden'">
        <ol class="flex flex-col gap-1 border-t border-default p-1.5">
          <li v-for="(option, index) in decision.options" :key="`${active}-${index}`">
            <button
              :aria-keyshortcuts="readonly ? undefined : String(index + 1)"
              :aria-pressed="chosen(index)"
              class="option flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-inverted aria-pressed:bg-accented/70"
              :disabled="busy || readonly"
              type="button"
              @click="choose(index)"
              @keydown.enter.space="$event.repeat && $event.preventDefault()"
            >
              <span
                class="mt-px grid size-5 shrink-0 place-items-center text-xs font-semibold tabular-nums ring-1 ring-default ring-inset"
                :class="[
                  chosen(index) ? 'bg-inverted text-inverted ring-0' : 'text-muted',
                  decision.multiple ? 'rounded-md' : 'rounded-full',
                ]"
              >
                <UIcon v-if="chosen(index)" class="size-3.5" name="i-mingcute-check-line" />
                <template v-else>{{ index + 1 }}</template>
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
