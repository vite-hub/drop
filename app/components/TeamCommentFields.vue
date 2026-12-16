<script setup lang="ts">
import * as v from "valibot"
import { type CommentFields, CommentFieldsSchema, commentFieldsProblem } from "#shared/comment-fields"

const { team, runs } = defineProps<{ team: string; runs: boolean }>()
const notify = useNotify()
const path = computed(() => `/api/comment-fields/${encodeURIComponent(team)}`)
const { data, status } = useAsyncData(
  () => `comment-fields:${team}`,
  () => $fetch<{ schema: CommentFields | null }>(path.value),
  { server: false },
)

const text = ref("")
watch(
  data,
  (next) => {
    text.value = next?.schema ? JSON.stringify(next.schema, null, 2) : ""
  },
  { immediate: true },
)
const parsed = computed((): { schema: CommentFields | null; problem: string | null } => {
  if (!text.value.trim()) return { schema: null, problem: null }
  let input: unknown
  try {
    input = JSON.parse(text.value)
  } catch {
    return { schema: null, problem: "This isn't valid JSON." }
  }
  const result = v.safeParse(CommentFieldsSchema, input, { abortEarly: true })
  return result.success
    ? { schema: result.output, problem: null }
    : { schema: null, problem: commentFieldsProblem(result.issues[0]) }
})
const preview = computed(() => (runs ? parsed.value.schema : (data.value?.schema ?? null)))
const rows = computed(() =>
  Object.entries(preview.value?.properties ?? {}).map(([name, property]) => ({
    name,
    title: property.title,
    required: preview.value?.required?.includes(name) ?? false,
    accepts:
      property.type === "boolean"
        ? "Yes or no"
        : property.type === "string"
          ? (property.enum?.join(", ") ?? "Text")
          : property.minimum !== undefined && property.maximum !== undefined
            ? `${property.minimum} to ${property.maximum}`
            : "Number",
  })),
)
const dirty = computed(
  () => text.value.trim() !== (data.value?.schema ? JSON.stringify(data.value.schema, null, 2) : ""),
)

const example: CommentFields = {
  type: "object",
  required: ["importance"],
  properties: {
    importance: { type: "integer", title: "Importance", minimum: 1, maximum: 5 },
    customer: { type: "string", title: "Customer" },
  },
}

const saving = ref(false)
async function save() {
  saving.value = true
  try {
    data.value = await $fetch<{ schema: CommentFields | null }>(path.value, {
      method: "PUT",
      body: { schema: parsed.value.schema },
    })
    notify.done(data.value.schema ? "Comment fields saved" : "Comment fields removed")
  } catch (error) {
    notify.fail("Couldn't save the comment fields", error)
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section v-if="status === 'success' && (runs || data?.schema)" aria-labelledby="team-comment-fields">
    <h2 id="team-comment-fields" class="mb-2 text-sm font-medium text-highlighted">Comment fields</h2>
    <form class="space-y-3 rounded-lg border border-default p-4" @submit.prevent="save">
      <p class="text-xs text-muted">
        What people fill in when they start a comment on one of the team's site reviews. Replies and agents' comments
        don't have them.
      </p>
      <template v-if="runs">
        <UiTextarea
          v-model="text"
          aria-label="Comment fields, as JSON Schema"
          autoresize
          class="w-full font-mono text-xs"
          :maxrows="24"
          :placeholder="JSON.stringify(example, null, 2)"
          :rows="6"
          spellcheck="false"
        />
        <p v-if="parsed.problem" class="text-xs text-error" role="alert">{{ parsed.problem }}</p>
      </template>
      <dl v-if="rows.length" class="divide-y divide-default rounded-md border border-default text-xs">
        <div v-for="row in rows" :key="row.name" class="flex justify-between gap-3 px-3 py-2">
          <dt class="text-highlighted">
            {{ row.title }}<span v-if="row.required" class="text-error" title="Required"> *</span>
          </dt>
          <dd class="text-right text-muted">{{ row.accepts }}</dd>
        </div>
      </dl>
      <div v-if="runs" class="flex justify-end gap-2">
        <UiButton
          v-if="!text.trim()"
          label="Use an example"
          size="sm"
          variant="ghost"
          @click="text = JSON.stringify(example, null, 2)"
        />
        <UiButton
          color="neutral"
          :disabled="!dirty || Boolean(parsed.problem)"
          label="Save fields"
          :loading="saving"
          size="sm"
          type="submit"
        />
      </div>
    </form>
  </section>
</template>
