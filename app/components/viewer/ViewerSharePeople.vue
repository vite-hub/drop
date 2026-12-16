<script setup lang="ts">
import type { AccessPerson } from "#shared/inbox"
import type { PresencePerson } from "~/composables/usePresence"

const props = defineProps<{ here: PresencePerson[]; site: boolean; access?: AccessPerson[]; busy?: boolean }>()
const emit = defineEmits<{ focus: [person: PresencePerson]; revoke: [person: AccessPerson] }>()

interface Row {
  id: string
  name: string
  image?: string | null
  here?: PresencePerson
  access?: AccessPerson
}
const rows = computed<Row[]>(() => {
  const access = props.access ?? []
  const present = new Set(props.here.map((person) => person.id))
  return [
    ...props.here.map((here) => ({ ...here, here, access: access.find((person) => person.id === here.id) })),
    ...access.filter((person) => !present.has(person.id)).map((person) => ({ ...person, access: person })),
  ]
})
const activity = (person: PresencePerson) =>
  [presenceWhere(person, props.site), presenceStatus(person)].filter(Boolean).join(" · ")
</script>

<template>
  <ul v-if="rows.length" aria-label="People" class="max-h-44 overflow-y-auto">
    <li v-for="row in rows" :key="row.id" class="flex h-8 items-center gap-2 pointer-coarse:h-11">
      <component
        :is="row.here?.typing ? 'button' : 'div'"
        class="flex min-w-0 flex-1 items-center gap-2 text-left"
        :class="row.here?.typing && '-mx-1 cursor-pointer rounded-md px-1 py-1 hover:bg-elevated'"
        :type="row.here?.typing ? 'button' : undefined"
        @click="row.here?.typing && emit('focus', row.here)"
      >
        <span class="relative flex shrink-0">
          <UiAvatar :alt="row.name" size="2xs" :src="row.image" />
          <span
            v-if="row.here"
            class="absolute -right-0.5 -bottom-0.5 size-2 rounded-full bg-success ring-2 ring-(--ui-bg)"
          />
        </span>
        <span class="truncate text-sm">{{ row.name }}</span>
        <span v-if="row.here && activity(row.here)" class="min-w-0 flex-1 truncate text-xs text-muted">{{
          activity(row.here)
        }}</span>
        <span v-else-if="row.here" class="sr-only">Here now</span>
      </component>
      <template v-if="row.access">
        <span class="shrink-0 text-xs text-muted"
          >{{ row.access.pending ? "Invited · " : "" }}{{ row.access.role === "comment" ? "Comment" : "View" }}</span
        >
        <UiButton
          :aria-label="row.access.pending ? `Cancel invitation for ${row.name}` : `Remove access for ${row.name}`"
          class="-mr-2 shrink-0"
          :disabled="busy"
          :label="row.access.pending ? 'Cancel' : 'Remove'"
          size="xs"
          variant="ghost"
          @click="emit('revoke', row.access)"
        />
      </template>
    </li>
  </ul>
</template>
