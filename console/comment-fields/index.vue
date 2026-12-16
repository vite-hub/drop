<script setup>
// Workaround: vite-hub/vitehub#6995
import { computed, nextTick, reactive, ref, useTemplateRef } from "vue"
import { useConsole } from "vite-hub/console/vue"
import { MAX_COMMENT_FIELDS, MAX_FIELD_TEXT } from "../../shared/comment-field-limits.js"

const TYPES = { string: "Text", choice: "Choice", integer: "Whole number", number: "Number", boolean: "Yes/No" }

const { call } = useConsole()
const { teams } = await call("comment-fields.read")

let nextId = 0
function rowsOf(schema) {
  return Object.entries(schema?.properties ?? {}).map(([key, property]) => ({
    id: ++nextId,
    key,
    ownKey: true,
    title: property.title,
    type: property.enum ? "choice" : property.type,
    required: schema.required?.includes(key) ?? false,
    options: property.enum?.join("\n") ?? "",
    minimum: property.minimum ?? "",
    maximum: property.maximum ?? "",
  }))
}

function propertyOf({ type, title, options, minimum, maximum }) {
  if (type === "choice")
    return {
      type: "string",
      title,
      enum: options
        .split("\n")
        .map((option) => option.trim())
        .filter(Boolean),
    }
  if (type === "integer" || type === "number")
    return {
      type,
      title,
      ...(minimum === "" ? {} : { minimum }),
      ...(maximum === "" ? {} : { maximum }),
    }
  return { type, title }
}

function schemaOf(rows) {
  const required = rows.filter((row) => row.required).map((row) => row.key)
  return {
    type: "object",
    ...(required.length ? { required } : {}),
    properties: Object.fromEntries(rows.map((row) => [row.key, propertyOf(row)])),
  }
}

function draftOf(schema) {
  const rows = rowsOf(schema)
  return { rows, saved: JSON.stringify(schemaOf(rows)), count: rows.length, errors: {}, error: "", status: "" }
}

const drafts = reactive(Object.fromEntries(teams.map((team) => [team.id, draftOf(team.schema)])))
const linked = new URLSearchParams(window.location.search).get("team")
const teamId = ref(teams.find((team) => team.id === linked)?.id ?? teams[0]?.id)
const team = computed(() => teams.find((item) => item.id === teamId.value))
const draft = computed(() => drafts[teamId.value])
const dirty = computed(() => JSON.stringify(schemaOf(draft.value.rows)) !== draft.value.saved)
const busy = ref(false)
const confirming = ref(false)
const sample = reactive({})

const root = useTemplateRef("root")
function focus(selector) {
  return nextTick(() => root.value?.querySelector(selector)?.focus())
}

function keyFor(row) {
  const base =
    row.title
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^[^a-z]+|_+$/g, "")
      .slice(0, 36) || "field"
  const taken = new Set(draft.value.rows.filter((other) => other !== row).map((other) => other.key))
  let key = base
  for (let n = 2; taken.has(key); n++) key = `${base}_${n}`
  return key
}

function retitle(row) {
  if (!row.ownKey) row.key = keyFor(row)
}

function add() {
  const row = {
    id: ++nextId,
    key: "",
    ownKey: false,
    title: "",
    type: "string",
    required: false,
    options: "",
    minimum: "",
    maximum: "",
  }
  row.key = keyFor(row)
  draft.value.rows.push(row)
  focus(`#cf-title-${row.id}`)
}

async function move(index, by) {
  const rows = draft.value.rows
  const [row] = rows.splice(index, 1)
  rows.splice(index + by, 0, row)
  const to = index + by
  const same = by < 0 ? "up" : "down"
  const end = to === 0 ? "down" : to === rows.length - 1 ? "up" : same
  await focus(`#cf-${end}-${row.id}`)
  draft.value.status = `${row.title || "Field"} moved to position ${to + 1} of ${rows.length}.`
}

function remove(index) {
  const [row] = draft.value.rows.splice(index, 1)
  draft.value.status = `${row.title || "Field"} removed.`
  focus("#cf-add")
}

const duplicates = computed(() => {
  const keys = draft.value.rows.map((row) => row.key)
  return new Set(keys.filter((key, index) => keys.indexOf(key) !== index))
})

function errorOf(row) {
  if (duplicates.value.has(row.key)) return "Another field uses this key. Give each field its own."
  return draft.value.errors[row.id]
}

async function write(schema, done) {
  const current = draft.value
  const id = teamId.value
  busy.value = true
  Object.assign(current, { errors: {}, error: "", status: "" })
  try {
    const result = await call("comment-fields.write", { team: id, schema })
    drafts[id] = { ...draftOf(result.schema), status: done }
  } catch (error) {
    const row = current.rows.find((item) => item.key === error.details?.field)
    const message = error.details?.message ?? error.message
    if (row) {
      current.errors[row.id] = message
      current.error = `Not saved. Check ${row.title || "the marked field"}.`
    } else current.error = `Not saved. ${message}`
    if (row) focus(`#cf-title-${row.id}`)
  } finally {
    busy.value = false
  }
}

function save() {
  if (duplicates.value.size) {
    draft.value.error = "Not saved. Two fields use the same key."
    return
  }
  write(schemaOf(draft.value.rows), "Saved.")
}

async function removeAll() {
  confirming.value = false
  if (draft.value.count) await write(null, "All fields removed.")
  else draft.value.rows = []
  focus("#cf-add")
}

async function ask() {
  confirming.value = true
  await focus("#cf-keep")
}

function keep() {
  confirming.value = false
  focus("#cf-remove-all")
}

function steps({ type, minimum, maximum }) {
  if (type !== "integer" || minimum === "" || maximum === "" || maximum - minimum >= 10) return null
  const values = []
  for (let value = Math.ceil(minimum); value <= Math.floor(maximum); value++) values.push(value)
  return values
}
</script>

<template>
  <div ref="root" class="cf">
    <p v-if="!team">
      There are no comment fields for you to edit. A team's owners and admins edit them, on a Drop with teams. On a team
      Drop, its admins do.
    </p>
    <template v-else>
      <header>
        <div>
          <h2>Comment fields</h2>
          <p>
            Rows that show under the comment box on {{ team.name ? `${team.name}'s drops` : "every site review" }}, for
            example how important a comment is. Up to {{ MAX_COMMENT_FIELDS }}.
          </p>
        </div>
        <label v-if="teams.length > 1" class="team">
          <span>Team</span>
          <select v-model="teamId" :disabled="busy" @change="confirming = false">
            <option v-for="item in teams" :key="item.id" :value="item.id">{{ item.name }}</option>
          </select>
        </label>
      </header>

      <div class="columns">
        <form novalidate @submit.prevent="save">
          <fieldset
            v-for="(row, index) in draft.rows"
            :key="row.id"
            :disabled="busy"
            :aria-describedby="errorOf(row) ? `cf-error-${row.id}` : undefined"
            :data-invalid="errorOf(row) ? '' : undefined"
          >
            <legend class="hidden">{{ row.title || `Field ${index + 1}` }}</legend>
            <div class="grid">
              <label>
                <span>Label</span>
                <input
                  :id="`cf-title-${row.id}`"
                  v-model="row.title"
                  type="text"
                  maxlength="80"
                  placeholder="Importance"
                  @input="retitle(row)"
                />
              </label>
              <label>
                <span>Type</span>
                <select v-model="row.type">
                  <option v-for="(label, value) in TYPES" :key="value" :value="value">{{ label }}</option>
                </select>
              </label>
              <label>
                <span>Key</span>
                <input
                  v-model="row.key"
                  class="key"
                  type="text"
                  maxlength="40"
                  spellcheck="false"
                  autocapitalize="off"
                  @input="row.ownKey = true"
                />
              </label>
              <label class="check">
                <input v-model="row.required" type="checkbox" />
                <span>Required</span>
              </label>
              <label v-if="row.type === 'choice'" class="wide">
                <span>Options, one per line</span>
                <textarea v-model="row.options" rows="3"></textarea>
              </label>
              <template v-if="row.type === 'integer' || row.type === 'number'">
                <label>
                  <span>Minimum</span>
                  <input v-model.number="row.minimum" type="number" step="any" placeholder="None" />
                </label>
                <label>
                  <span>Maximum</span>
                  <input v-model.number="row.maximum" type="number" step="any" placeholder="None" />
                </label>
              </template>
            </div>
            <p v-if="errorOf(row)" :id="`cf-error-${row.id}`" class="error" aria-live="polite">{{ errorOf(row) }}</p>
            <div class="actions">
              <button
                :id="`cf-up-${row.id}`"
                type="button"
                :disabled="index === 0"
                :aria-label="`Move ${row.title || `field ${index + 1}`} up`"
                @click="move(index, -1)"
              >
                Move up
              </button>
              <button
                :id="`cf-down-${row.id}`"
                type="button"
                :disabled="index === draft.rows.length - 1"
                :aria-label="`Move ${row.title || `field ${index + 1}`} down`"
                @click="move(index, 1)"
              >
                Move down
              </button>
              <button type="button" :aria-label="`Remove ${row.title || `field ${index + 1}`}`" @click="remove(index)">
                Remove
              </button>
            </div>
          </fieldset>

          <button
            id="cf-add"
            class="add"
            type="button"
            :disabled="busy || draft.rows.length >= MAX_COMMENT_FIELDS"
            @click="add"
          >
            Add a field
          </button>

          <footer>
            <button class="primary" type="submit" :disabled="busy || !dirty || !draft.rows.length">
              {{ busy ? "Saving…" : "Save" }}
            </button>
            <span role="status" aria-live="polite" class="status">{{
              draft.error ? "" : dirty ? "Unsaved changes" : draft.status
            }}</span>
            <template v-if="confirming">
              <span class="confirm">Remove every field from {{ team.name ?? "this Drop" }}?</span>
              <button type="button" class="danger" :disabled="busy" @click="removeAll">Remove all</button>
              <button id="cf-keep" type="button" @click="keep">Keep them</button>
            </template>
            <button
              v-else-if="draft.count || draft.rows.length"
              id="cf-remove-all"
              type="button"
              class="end"
              :disabled="busy"
              @click="ask"
            >
              Remove all fields
            </button>
          </footer>
          <p class="error" role="alert">{{ draft.error }}</p>
        </form>

        <section class="preview" aria-labelledby="cf-preview">
          <h3 id="cf-preview">Preview</h3>
          <div class="composer">
            <div class="comment" aria-hidden="true">Write a comment…</div>
            <div v-for="row in draft.rows" :key="row.id" class="row">
              <span :id="`cf-sample-${row.id}`" class="label">
                {{ row.title || "Untitled" }}<span v-if="row.required" class="mark" aria-hidden="true">*</span>
              </span>
              <div v-if="steps(row)" class="steps" role="group" :aria-labelledby="`cf-sample-${row.id}`">
                <button
                  v-for="value in steps(row)"
                  :key="value"
                  type="button"
                  :aria-pressed="sample[row.id] === value"
                  @click="sample[row.id] = sample[row.id] === value ? undefined : value"
                >
                  {{ value }}
                </button>
              </div>
              <select v-else-if="row.type === 'choice'" :aria-labelledby="`cf-sample-${row.id}`">
                <option value="">{{ row.required ? "Choose" : "Auto" }}</option>
                <option v-for="(option, at) in propertyOf(row).enum" :key="at">{{ option }}</option>
              </select>
              <input
                v-else-if="row.type === 'boolean'"
                type="checkbox"
                :aria-labelledby="`cf-sample-${row.id}`"
                :aria-required="row.required"
              />
              <input
                v-else-if="row.type === 'string'"
                type="text"
                :maxlength="MAX_FIELD_TEXT"
                :aria-labelledby="`cf-sample-${row.id}`"
                :aria-required="row.required"
              />
              <input
                v-else
                type="number"
                :min="row.minimum"
                :max="row.maximum"
                :step="row.type === 'integer' ? 1 : 'any'"
                :aria-labelledby="`cf-sample-${row.id}`"
                :aria-required="row.required"
              />
            </div>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<style scoped>
.cf {
  max-width: 64rem;
  font-size: 0.8125rem;
}
header {
  display: flex;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 1rem;
}
header > div {
  flex: 1 1 20rem;
}
h2 {
  font-weight: 600;
  font-size: 1rem;
}
h3 {
  font-weight: 500;
}
header p {
  margin-top: 0.25rem;
  max-width: 75ch;
  color: var(--muted-foreground);
}
.columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 20rem);
  gap: 2rem;
  align-items: start;
  margin-top: 1.5rem;
}
form {
  display: grid;
  gap: 0.75rem;
}
fieldset {
  min-width: 0;
  margin: 0;
  padding: 0.75rem;
  border: 1px solid var(--border);
  border-radius: 0.5rem;
}
fieldset[data-invalid] {
  border-color: var(--destructive, #c0262d);
}
.hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
.grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 0.75rem;
  align-items: end;
}
label {
  display: grid;
  gap: 0.3rem;
  min-width: 0;
}
label > span {
  color: var(--muted-foreground);
}
.wide {
  grid-column: 1 / -1;
}
.check {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-height: 2rem;
}
.check > span {
  color: var(--foreground);
}
input:not([type="checkbox"]),
select,
textarea {
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 2rem;
  padding: 0.3rem 0.5rem;
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  background: var(--background);
  color: var(--foreground);
  font-size: 0.8125rem;
}
textarea {
  resize: vertical;
}
input[type="checkbox"] {
  width: 1rem;
  height: 1rem;
  accent-color: var(--foreground);
}
.key {
  font-family: ui-monospace, monospace;
}
button {
  min-height: 2rem;
  padding: 0.3rem 0.625rem;
  border: 1px solid var(--border);
  border-radius: 0.375rem;
  background: var(--background);
  color: var(--foreground);
  font-size: 0.8125rem;
}
button:enabled,
select:enabled {
  cursor: pointer;
}
button:disabled {
  opacity: 0.45;
}
:is(button, input, select, textarea):focus-visible {
  outline: 2px solid var(--ring);
  outline-offset: 1px;
}
.primary {
  border-color: var(--foreground);
  background: var(--foreground);
  color: var(--background);
}
.danger,
.error {
  color: var(--destructive, #c0262d);
}
.error:not(:empty) {
  margin-top: 0.5rem;
}
.actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.25rem;
  margin-top: 0.5rem;
}
.actions button {
  border-color: transparent;
  color: var(--muted-foreground);
}
.add {
  justify-self: start;
}
footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.5rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--border);
}
.status {
  color: var(--muted-foreground);
}
.end,
.confirm {
  margin-left: auto;
}
.preview {
  position: sticky;
  top: 1rem;
  display: grid;
  gap: 0.5rem;
}
.composer {
  display: grid;
  gap: 0.5rem;
  padding: 0.75rem;
  border: 1px solid var(--border);
  border-radius: 0.75rem;
  background: var(--background);
}
.comment {
  min-height: 3rem;
  color: var(--muted-foreground);
}
.row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 0.75rem;
  align-items: center;
  min-height: 2rem;
}
.label {
  max-width: 9rem;
  overflow-wrap: anywhere;
  color: var(--muted-foreground);
}
.mark {
  margin-left: 0.125rem;
}
.row > :last-child {
  justify-self: end;
}
.row :is(select, input[type="text"], input[type="number"]) {
  max-width: 12rem;
}
.steps {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.25rem;
}
.steps button {
  min-width: 2rem;
  padding: 0.25rem;
  font-variant-numeric: tabular-nums;
}
.steps button[aria-pressed="true"] {
  border-color: var(--foreground);
  background: var(--foreground);
  color: var(--background);
}
@media (max-width: 52rem) {
  .columns {
    grid-template-columns: minmax(0, 1fr);
  }
  .preview {
    position: static;
  }
}
</style>
