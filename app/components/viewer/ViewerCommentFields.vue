<script setup lang="ts">
import type { CommentFields } from "#shared/comment-fields"
import { MAX_FIELD_TEXT } from "#shared/comment-fields"

const fields = injectSiteCommentFields()!
const { schema, values } = fields
const id = useId()

type Property = CommentFields["properties"][string]
function steps(property: Property) {
  if (property.type !== "integer" || property.minimum === undefined || property.maximum === undefined) return
  if (property.maximum - property.minimum >= 10) return
  const first = Math.ceil(property.minimum)
  return Array.from({ length: Math.floor(property.maximum) - first + 1 }, (_, index) => first + index)
}
const rows = computed(() =>
  Object.entries(schema.value?.properties ?? {}).map(([name, property]) => ({
    name,
    property,
    id: `${id}-${name}`,
    steps: steps(property),
    required: fields.required(name),
    options: property.type === "string" ? property.enum : undefined,
  })),
)
function input(name: string, property: Property, event: Event) {
  // SAFETY: the listener is on the input and the select below.
  const value = (event.target as HTMLInputElement | HTMLSelectElement).value
  fields.set(name, value !== "" && (property.type === "integer" || property.type === "number") ? Number(value) : value)
}
function check(name: string, event: Event) {
  // SAFETY: the listener is on the checkbox below.
  const { checked } = event.target as HTMLInputElement
  fields.set(name, checked || fields.required(name) ? checked : undefined)
}
function press(name: string, step: number) {
  fields.set(name, values.value[name] === step && !fields.required(name) ? undefined : step)
}
const control =
  "h-7 min-w-0 rounded-md border border-default bg-default px-2 text-default outline-none focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
</script>

<template>
  <div
    v-if="rows.length"
    data-comment-fields
    class="grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2.5 gap-y-1.5 py-1.5 text-xs"
  >
    <template v-for="row in rows" :key="row.name">
      <component
        :is="row.steps ? 'span' : 'label'"
        :id="`${row.id}-label`"
        :for="row.steps ? undefined : row.id"
        class="max-w-28 text-muted [overflow-wrap:anywhere]"
      >
        {{ row.property.title }}<span v-if="row.required" aria-hidden="true" class="ml-0.5 text-error">*</span>
      </component>
      <div class="flex min-w-0 justify-end">
        <div
          v-if="row.steps"
          role="group"
          :aria-labelledby="`${row.id}-label`"
          class="flex flex-wrap justify-end gap-[3px]"
        >
          <button
            v-for="step in row.steps"
            :key="step"
            type="button"
            class="h-7 min-w-7 cursor-pointer rounded-md border border-default px-1 font-medium text-default outline-none hover:bg-elevated focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted) aria-pressed:border-inverted aria-pressed:bg-inverted aria-pressed:text-inverted"
            :aria-pressed="values[row.name] === step"
            @click="press(row.name, step)"
          >
            {{ step }}
          </button>
        </div>
        <select
          v-else-if="row.options"
          :id="row.id"
          :class="[control, 'max-w-full']"
          :required="row.required"
          :value="values[row.name] ?? ''"
          @change="input(row.name, row.property, $event)"
        >
          <option value="">{{ row.required ? "Choose" : "Auto" }}</option>
          <option v-for="option in row.options" :key="option" :value="option">{{ option }}</option>
        </select>
        <input
          v-else-if="row.property.type === 'boolean'"
          :id="row.id"
          type="checkbox"
          class="size-4 accent-(--ui-bg-inverted) outline-none focus-visible:ring-2 focus-visible:ring-(--ui-border-inverted)"
          :checked="values[row.name] === true"
          @change="check(row.name, $event)"
        />
        <input
          v-else
          :id="row.id"
          :class="[control, 'w-36']"
          :type="row.property.type === 'string' ? 'text' : 'number'"
          :maxlength="row.property.type === 'string' ? MAX_FIELD_TEXT : undefined"
          :min="'minimum' in row.property ? row.property.minimum : undefined"
          :max="'maximum' in row.property ? row.property.maximum : undefined"
          :step="row.property.type === 'integer' ? 1 : 'any'"
          :required="row.required"
          :value="values[row.name] ?? ''"
          @input="input(row.name, row.property, $event)"
        />
      </div>
    </template>
  </div>
</template>
