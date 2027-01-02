<script setup lang="ts">
import { isPollPreview } from "comark-quiz/option"
import { choicesFor } from "#shared/poll-results"
import type { DropDecision, DropPick, PollVoter } from "#shared/types"

const {
  decision,
  pick,
  version,
  draftScope,
  busy = false,
  readonly = false,
} = defineProps<{
  decision: DropDecision & { votes?: DropPick[]; voters?: PollVoter[] }
  pick: DropPick | null
  version: number
  draftScope?: string
  busy?: boolean
  readonly?: boolean
}>()
const emit = defineEmits<{ choose: [options: number[]] }>()

const delivery = useInboxDelivery()
const { text: draft, error: draftError } = useDraft(
  () => (draftScope ? delivery.account() : undefined),
  () => `${draftScope}:${decision.id}`,
)

const FACES = 3
const titleId = useId()
const root = useTemplateRef<HTMLElement>("root")
const options = computed(() =>
  decision.options.map((option) =>
    option.detail && isPollPreview(option.title, option.detail)
      ? { ...option, title: option.detail, detail: undefined }
      : option,
  ),
)
const picking = ref<number[]>()
const viewing = ref(false)
watch(
  () => pick?.at,
  () => {
    picking.value = undefined
    viewing.value = false
  },
)
const chosen = computed(() => picking.value ?? pick?.choices.map(({ option }) => option) ?? [])
const answers = computed(() =>
  (pick && !picking.value) || readonly
    ? (decision.votes ?? []).map((vote) => ({
        name: vote.mine ? "You" : (vote.by ?? "Someone"),
        image: vote.image,
        at: vote.at,
        text: vote.text,
        options: choicesFor(decision, vote, version).map(({ option }) => option),
      }))
    : [],
)
const others = computed(() => votersOf(decision.votes))
const early = computed(() => (answers.value.length ? [] : (decision.voters ?? others.value)))
const results = computed(() =>
  options.value.map((_, at) => {
    const voters = answers.value.filter((answer) => answer.options.includes(at))
    return { voters, share: `${Math.round((voters.length / answers.value.length) * 100)}%` }
  }),
)
const ownWords = computed(() => answers.value.filter((answer) => !answer.options.length && answer.text))
const names = (voters: PollVoter[]) => new Intl.ListFormat("en").format(voters.map(({ name }) => name))
const sendLabel = computed(() => {
  const count = picking.value?.length
  if (!count) return "Remove your answer"
  return count === 1 ? "Send 1 answer" : `Send ${count} answers`
})

function choose(at: number) {
  if (busy || readonly || viewing.value) return
  const has = chosen.value.includes(at)
  if (!decision.multiple) return emit("choose", has ? [] : [at])
  const next = has ? chosen.value.filter((option) => option !== at) : [...chosen.value, at]
  picking.value = next.length || pick ? next : undefined
}
const focus = (at: number) => root.value?.querySelectorAll<HTMLElement>(".option")[at]?.focus()
function step(event: KeyboardEvent, by: number) {
  const buttons = [...(root.value?.querySelectorAll<HTMLElement>(".option") ?? [])]
  event.preventDefault()
  event.stopPropagation()
  buttons.at((buttons.findIndex((button) => button === event.target) + by) % buttons.length)?.focus()
}
defineExpose({ draft, draftError, focus, choose })
</script>

<template>
  <div ref="root" class="poll">
    <h4 :id="titleId">{{ decision.question }}</h4>
    <template v-if="viewing">
      <template v-for="(option, at) in options" :key="at">
        <section v-if="results[at]!.voters.length" class="result">
          <h5>
            <span>{{ option.title }}</span>
            <span>{{ results[at]!.share }}</span>
          </h5>
          <ul>
            <li v-for="voter in results[at]!.voters" :key="voter.name + voter.at">
              <ViewerChatFace :speaker="voter" /> {{ voter.name }}
              <time :datetime="new Date(voter.at).toISOString()" :title="messageTimeTitle(voter.at)">{{
                messageTime(voter.at, Date.now())
              }}</time>
            </li>
          </ul>
        </section>
      </template>
      <section v-if="ownWords.length" class="result">
        <h5>In their own words</h5>
        <ul>
          <li v-for="voter in ownWords" :key="voter.name + voter.at">
            <ViewerChatFace :speaker="voter" />
            <span class="min-w-0"><b class="font-medium">{{ voter.name }}</b> {{ voter.text }}</span>
          </li>
        </ul>
      </section>
      <button class="action" type="button" @click="viewing = false">Back to the question</button>
    </template>
    <template v-else>
      <div
        :aria-labelledby="titleId"
        :role="decision.multiple ? 'group' : 'radiogroup'"
        @keydown.down="step($event, 1)"
        @keydown.up="step($event, -1)"
      >
        <button
          v-for="(option, at) in options"
          :key="at"
          :aria-checked="chosen.includes(at)"
          class="option"
          :data-results="answers.length ? '' : undefined"
          :disabled="busy || readonly"
          :role="decision.multiple ? 'checkbox' : 'radio'"
          type="button"
          @click="choose(at)"
          @keydown.enter.space="$event.repeat && $event.preventDefault()"
        >
          <span class="mark"><Icon v-if="decision.multiple" name="i-mingcute-check-line" /></span>
          <span class="title">
            {{ option.title
            }}<template v-if="option.recommended && !answers.length"
              >&nbsp;<span :aria-label="option.recommended" class="recommended" role="img" :title="option.recommended"
                ><Icon name="i-mingcute-star-fill" /></span
            ></template>
          </span>
          <span v-if="answers.length" class="voted">
            <span
              v-if="results[at]!.voters.length"
              :aria-label="names(results[at]!.voters)"
              class="faces"
              role="img"
              :title="names(results[at]!.voters)"
            >
              <ViewerChatFace
                v-for="(voter, n) in results[at]!.voters.slice(0, FACES)"
                :key="n"
                small
                :speaker="voter"
              />
              <span v-if="results[at]!.voters.length > FACES">+{{ results[at]!.voters.length - FACES }}</span>
            </span>
            <span class="share">{{ results[at]!.share }}</span>
          </span>
          <span v-if="option.detail" class="detail">{{ option.detail }}</span>
          <img
            v-if="option.image"
            :alt="option.image.alt"
            class="col-span-2 col-start-2 mt-2 max-h-40 rounded-lg"
            draggable="false"
            loading="lazy"
            :src="option.image.src"
          />
          <span
            aria-hidden="true"
            class="line"
            :style="answers.length ? { '--share': results[at]!.share } : undefined"
          />
        </button>
      </div>
      <button
        v-if="picking"
        class="action send"
        :disabled="busy"
        type="button"
        @click="
          emit(
            'choose',
            picking.toSorted((a, b) => a - b),
          )
        "
      >
        {{ sendLabel }}
      </button>
      <button v-if="answers.length && others.length" class="action" type="button" @click="viewing = true">
        View answers ({{ answers.length }})
      </button>
    </template>
    <div class="foot">
      <template v-if="early.length">
        <span :aria-label="names(early)" class="faces" role="img" :title="names(early)">
          <ViewerChatFace v-for="(voter, n) in early.slice(0, FACES)" :key="n" small :speaker="voter" />
          <span v-if="early.length > FACES">+{{ early.length - FACES }}</span>
        </span>
        <span class="answered">{{ early.length }} answered</span>
      </template>
      <slot />
    </div>
  </div>
</template>

<style scoped>
.poll {
  --line: light-dark(rgb(0 0 0 / 0.1), rgb(255 255 255 / 0.12));
  --wash: light-dark(rgb(0 0 0 / 0.03), rgb(255 255 255 / 0.04));
}
h4 {
  padding: 0 12px 4px;
  font-size: 14px;
  font-weight: 600;
  text-wrap: pretty;
}
.option {
  display: grid;
  grid-template-columns: 14px minmax(0, 1fr) auto;
  column-gap: 5px;
  align-items: start;
  width: 100%;
  min-height: 44px;
  padding: 9px 12px 0;
  text-align: left;
}
.option:not(:disabled):hover,
.action:not(:disabled):hover {
  background: var(--wash);
}
:is(.option, .action):focus-visible {
  outline: 2px solid var(--ui-border-inverted);
  outline-offset: -2px;
  border-radius: 6px;
}
.mark {
  display: grid;
  place-items: center;
  width: 14px;
  height: 14px;
  margin-top: 3px;
  border: 1.5px solid var(--ui-text-dimmed);
  border-radius: 50%;
  color: var(--ui-bg);
  font-size: 10px;
}
[role="checkbox"] .mark {
  border-radius: 4px;
}
[role="radio"] .mark::before {
  content: "";
  width: 5px;
  height: 5px;
  border-radius: 50%;
  background: var(--ui-bg);
}
[aria-checked="false"] .mark::before,
[aria-checked="false"] .mark > * {
  opacity: 0;
}
[aria-checked="true"] .mark {
  border-color: var(--ui-text-highlighted);
  background: var(--ui-text-highlighted);
}
.title {
  grid-column: 2;
  overflow-wrap: anywhere;
}
[aria-checked="true"] .title {
  font-weight: 500;
}
.recommended {
  display: inline-grid;
  color: light-dark(oklch(0.77 0.16 75), oklch(0.82 0.15 80));
  font-size: 14px;
  vertical-align: -2px;
}
.voted {
  display: flex;
  gap: 5px;
  align-items: center;
  height: 20px;
}
.share {
  min-width: 30px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.faces {
  display: flex;
  gap: 2px;
  align-items: center;
  color: var(--ui-text-muted);
  font-size: 12px;
}
.faces > :deep([class*="size-4"]) {
  background: light-dark(#fff, oklch(0.32 0 0));
}
.detail {
  grid-column: 1 / -1;
  margin-top: -1px;
  color: var(--ui-text-muted);
  font-size: 14px;
  line-height: 18px;
}
.line {
  grid-column: 1 / -1;
  align-self: end;
  height: 4px;
  margin-top: 9px;
  overflow: hidden;
  border-radius: 2px;
  background: linear-gradient(var(--line), var(--line)) bottom / 100% 1px no-repeat;
}
.option:last-of-type:not([data-results]) .line {
  height: 0;
}
[data-results] .line {
  background: var(--line);
}
[data-results] .line::after {
  content: "";
  display: block;
  width: var(--share);
  height: 100%;
  border-radius: 2px;
  background: var(--ui-text-dimmed);
}
[data-results][aria-checked="true"] .line::after {
  background: var(--ui-text-highlighted);
}
.action {
  display: block;
  width: 100%;
  min-height: 32px;
  margin-top: 4px;
  font-size: 14px;
  font-weight: 500;
  text-align: center;
}
.send {
  color: var(--ui-info);
}
.result {
  padding: 0 12px;
}
h5 {
  display: flex;
  gap: 8px;
  justify-content: space-between;
  margin-top: 8px;
  color: var(--ui-text-muted);
  font-size: 12px;
  line-height: 18px;
}
li {
  display: flex;
  gap: 8px;
  align-items: center;
  min-height: 30px;
  overflow-wrap: anywhere;
}
li time {
  margin-left: auto;
  color: var(--ui-text-muted);
  font-size: 12px;
  white-space: nowrap;
}
.foot {
  display: flex;
  gap: 8px;
  align-items: center;
  min-height: 18px;
  padding: 2px 12px 0;
}
.answered {
  color: var(--ui-text-muted);
  font-size: 12px;
}
@media (pointer: coarse) {
  .action {
    min-height: 44px;
  }
}
@media (prefers-reduced-motion: no-preference) {
  [data-results] .line::after {
    animation: grow 320ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  @keyframes grow {
    from {
      width: 0;
    }
  }
}
</style>
