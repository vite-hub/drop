<script setup lang="ts">
import type { DropDecision, DropPick } from "#shared/types"

const props = defineProps<{ decision: DropDecision; pick: DropPick | null; busy?: boolean; readonly?: boolean }>()
const emit = defineEmits<{ pick: [option: number]; clear: [] }>()
const collapsed = defineModel<boolean>("collapsed", { default: false })

const picked = computed(() => (props.pick ? props.decision.options[props.pick.option] : undefined))
const count = computed(() => props.decision.options.length)
const summary = computed(() =>
  picked.value
    ? `Picked ${picked.value.title}`
    : props.readonly
      ? `${count.value} options`
      : `${count.value} options · 1–${count.value} to pick`,
)
function choose(index: number) {
  if (props.busy || props.readonly) return
  if (props.pick?.option === index) emit("clear")
  else emit("pick", index)
}
</script>

<template>
  <section
    aria-label="Decision"
    class="decision pointer-events-auto relative w-full max-w-md overflow-hidden"
    :class="
      collapsed
        ? 'decision-tab surface-review border border-b-0 border-default'
        : 'rounded-[12px] bg-default shadow-md ring ring-default'
    "
    data-decision
    :data-collapsed="collapsed || undefined"
  >
    <button
      :aria-expanded="!collapsed"
      :aria-label="collapsed ? `Question: ${decision.question} · ${summary}` : undefined"
      class="flex w-full min-w-0 items-center text-left outline-none focus-visible:ring-2 focus-visible:ring-inverted focus-visible:ring-inset"
      :class="collapsed ? 'h-7 gap-1.5 px-2.5 text-xs text-muted hover:text-highlighted' : 'h-10 gap-2 px-3'"
      :title="collapsed ? decision.question : undefined"
      type="button"
      @click="collapsed = !collapsed"
    >
      <template v-if="collapsed">
        <UIcon
          class="size-3.5 shrink-0"
          :class="pick ? 'text-highlighted' : ''"
          :name="pick ? 'i-mingcute-check-circle-line' : 'i-mingcute-checkbox-line'"
        />
        <span class="font-medium">Question</span>
        <span v-if="pick" class="tabular-nums">· {{ pick.option + 1 }}</span>
      </template>
      <template v-else>
        <UIcon class="size-3.5 shrink-0 text-muted" name="i-mingcute-checkbox-line" />
        <span class="min-w-0 flex-1 truncate text-sm">
          <span class="font-medium text-highlighted">{{ decision.question }}</span>
          <span class="text-muted"> · {{ summary }}</span>
        </span>
      </template>
      <UIcon
        class="size-4 shrink-0 text-muted transition-transform duration-200 ease-(--ease-out)"
        :class="collapsed ? 'rotate-180' : ''"
        name="i-mingcute-down-line"
      />
    </button>
    <div class="decision-body" :inert="collapsed">
      <div class="min-h-0 overflow-hidden">
        <ol class="flex flex-col gap-1 border-t border-default p-1.5">
          <li v-for="(option, index) in decision.options" :key="index">
            <button
              :aria-keyshortcuts="readonly ? undefined : String(index + 1)"
              :aria-pressed="pick?.option === index"
              class="option flex w-full items-start gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-inverted aria-pressed:bg-accented/70"
              :disabled="busy || readonly"
              type="button"
              @click="choose(index)"
              @keydown.enter.space="$event.repeat && $event.preventDefault()"
            >
              <span
                class="mt-px grid size-5 shrink-0 place-items-center rounded-md text-xs font-semibold tabular-nums ring-1 ring-default ring-inset"
                :class="pick?.option === index ? 'bg-inverted text-inverted ring-0' : 'text-muted'"
              >
                <UIcon v-if="pick?.option === index" class="size-3.5" name="i-mingcute-check-line" />
                <template v-else>{{ index + 1 }}</template>
              </span>
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-medium text-highlighted">{{ option.title }}</span>
                <span v-if="option.detail" class="block text-xs text-muted">{{ option.detail }}</span>
              </span>
            </button>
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
  margin-bottom: calc(-0.5rem - 1px);
  border-radius: 10px 10px 0 0;
  box-shadow: none;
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
