<script setup lang="ts">
import type { PresencePerson } from "~/composables/usePresence"

const props = defineProps<{ people: PresencePerson[]; site: boolean }>()
const showCursors = defineModel<boolean>("showCursors", { required: true })
const emit = defineEmits<{ focus: [person: PresencePerson] }>()
const open = ref(false)

function whereOf(person: PresencePerson) {
  if (person.agent)
    return [person.agent.via && "via " + person.agent.via, person.agent.owner].filter(Boolean).join(" · ")
  if (!props.site) return ""
  if (!person.at) return "In Drop"
  const url = URL.parse(person.at)
  return url ? url.pathname + url.search : person.at
}
function status(person: PresencePerson) {
  if (!person.typing) return person.agent ? "Watching" : ""
  const action = person.agent ? "Working" : "Typing"
  return "thread" in person.typing ? action + " on #" + person.typing.thread : action
}
function label(person: PresencePerson) {
  return [person.name, whereOf(person), status(person)].filter(Boolean).join(" · ")
}
function select(person: PresencePerson) {
  if (person.typing) emit("focus", person)
  open.value = !person.typing
}
</script>

<template>
  <div class="flex shrink-0 items-center">
    <UTooltip v-for="person in people.slice(0, 3)" :key="person.id" :text="label(person)">
      <button
        type="button"
        data-pill-icon
        class="grid cursor-pointer place-items-center"
        :aria-label="label(person)"
        @click="select(person)"
      >
        <span class="relative flex">
          <UAvatar :alt="person.name" size="2xs" :src="person.image" />
          <ViewerTyping v-if="person.typing" class="absolute inset-0" />
        </span>
      </button>
    </UTooltip>
    <UPopover
      v-model:open="open"
      :content="{ align: 'end', side: 'top' }"
      :ui="{ content: 'w-[min(16rem,calc(100vw-1rem))] rounded-[12px]' }"
    >
      <UButton
        aria-label="Who's here"
        class="px-1"
        color="neutral"
        :label="people.length > 3 ? '+' + (people.length - 3) : undefined"
        size="xs"
        trailing-icon="i-mingcute-down-line"
        variant="ghost"
      />
      <template #content>
        <div class="flex flex-col gap-1 p-2">
          <h2 class="px-1.5 pt-1 pb-0.5 text-xs font-medium text-muted">Here now</h2>
          <ul>
            <li v-for="person in people" :key="person.id">
              <button
                type="button"
                class="flex w-full items-center gap-2 rounded-md px-1.5 py-1 text-left enabled:hover:bg-elevated"
                :disabled="!person.typing"
                @click="select(person)"
              >
                <UAvatar :alt="person.name" size="2xs" :src="person.image" />
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-sm text-highlighted">{{ person.name }}</span>
                  <span v-if="whereOf(person)" class="block truncate text-xs text-muted">{{ whereOf(person) }}</span>
                </span>
                <span class="text-xs text-muted">{{ status(person) }}</span>
              </button>
            </li>
          </ul>
          <USeparator class="my-1" />
          <USwitch v-model="showCursors" class="px-1.5 pb-1" label="Show cursors" size="sm" />
        </div>
      </template>
    </UPopover>
  </div>
</template>
