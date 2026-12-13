<script setup lang="ts">
import {
  ComboboxRoot,
  ComboboxAnchor,
  ComboboxInput,
  ComboboxPortal,
  ComboboxContent,
  ComboboxItem,
  ComboboxEmpty,
} from "reka-ui"
import type { AccessPerson, AccessRole } from "#shared/inbox"

const props = defineProps<{ dropId: string }>()
const notify = useNotify()
const inputId = useId()
const permissionId = useId()
const term = ref("")
const selected = shallowRef<AccessPerson>()
watch(
  selected,
  (person) => {
    if (person) document.getElementById(permissionId)?.focus()
  },
  { flush: "post" },
)
const role = ref<AccessRole>("view")
const roles = [
  { label: "Can view", value: "view" },
  { label: "Can comment", value: "comment" },
]
const busy = ref(false)
const notice = ref("")
const query = refDebounced(term, 180)
const email = computed(() => (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(term.value.trim()) ? term.value.trim() : ""))
const {
  data: access,
  refresh,
  status,
} = useApi<{ people: AccessPerson[] }>("/api/inbox/access", {
  key: () => keys.access(props.dropId),
  method: "POST",
  body: computed(() => ({ action: "list", dropId: props.dropId })),
  server: false,
  default: () => ({ people: [] }),
})
const { data: contacts, status: searching } = useApi<{ people: AccessPerson[] }>("/api/inbox/access", {
  key: () => keys.contacts(props.dropId),
  method: "POST",
  body: computed(() => ({ action: "people", dropId: props.dropId, query: query.value.trim().slice(0, 80) })),
  server: false,
  default: () => ({ people: [] }),
})
const suggestions = computed<AccessPerson[]>(() => {
  if (email.value) return [{ id: "", name: email.value }]
  if (query.value !== term.value) return []
  return contacts.value.people.filter((person) => !access.value.people.some((existing) => existing.id === person.id))
})

async function invite() {
  if (busy.value || (!selected.value && !email.value)) return
  const to = selected.value?.id ? { userId: selected.value.id } : { to: selected.value?.name ?? email.value }
  busy.value = true
  notice.value = ""
  try {
    const result = await $fetch<{ delivered: boolean; recipient: { name: string } }>("/api/inbox/access", {
      method: "POST",
      body: { action: "invite", dropId: props.dropId, role: role.value, ...to },
    })
    selected.value = undefined
    role.value = "view"
    term.value = ""
    notice.value = result.delivered
      ? `Invited ${result.recipient.name}`
      : `${result.recipient.name} already has an invitation`
    await refresh()
  } catch (error) {
    notify.fail("Couldn't invite this person", error)
  } finally {
    busy.value = false
  }
}

async function revoke(person: AccessPerson) {
  busy.value = true
  notice.value = ""
  try {
    await $fetch("/api/inbox/access", {
      method: "POST",
      body: { action: "revoke", dropId: props.dropId, userId: person.id },
    })
    await refresh()
    notice.value = person.pending ? "Invitation cancelled" : "Personal access removed"
  } catch (error) {
    notify.fail("Couldn't remove access", error)
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <div class="space-y-2 border-b border-default pb-3">
    <form class="flex flex-wrap items-center justify-between gap-2" @submit.prevent="invite">
      <div v-if="selected" class="flex min-w-0 basis-full items-center gap-2 rounded-md bg-elevated py-1 pr-1 pl-2">
        <UiAvatar :alt="selected.name" :src="selected.image ?? undefined" size="2xs" />
        <span class="min-w-0 text-sm wrap-anywhere">{{ selected.name }}</span>
        <UiButton
          aria-label="Change recipient"
          class="ml-auto shrink-0"
          :disabled="busy"
          icon="i-mingcute-close-line"
          size="xs"
          variant="ghost"
          @click="selected = undefined"
        />
      </div>
      <template v-else>
        <label :for="inputId" class="sr-only">Invite by name or account email</label>
        <ComboboxRoot
          v-model="selected"
          class="min-w-0 flex-1"
          :class="{ 'basis-full': email }"
          :disabled="busy"
          ignore-filter
          open-on-click
          :reset-search-term-on-blur="false"
        >
          <ComboboxAnchor
            ><ComboboxInput
              :id="inputId"
              v-model="term"
              placeholder="Name or account email"
              autocomplete="off"
              :spellcheck="false"
              :maxlength="254"
              class="ui-field h-9 w-full px-3 pointer-coarse:h-11"
          /></ComboboxAnchor>
          <ComboboxPortal
            ><ComboboxContent
              position="popper"
              :side-offset="5"
              :collision-padding="8"
              :class="floatingPanel"
              class="max-h-60 w-(--reka-combobox-trigger-width) overflow-auto p-1 text-sm"
            >
              <ComboboxItem
                v-for="item in suggestions"
                :key="item.id"
                :value="item"
                class="flex cursor-pointer items-center gap-2 rounded-md p-2 outline-none data-highlighted:bg-elevated"
              >
                <UiAvatar :alt="item.name" :src="item.image ?? undefined" size="2xs" />
                <span class="min-w-0 truncate">{{ item.name }}</span>
                <span
                  v-if="item.id && suggestions.some((other) => other.name === item.name && other.id !== item.id)"
                  class="ml-auto font-mono text-xs text-muted"
                  >{{ item.id }}</span
                >
              </ComboboxItem>
              <ComboboxEmpty class="p-2 text-muted">{{
                searching === "pending" ? "Searching…" : "Enter their full Drop email address"
              }}</ComboboxEmpty>
            </ComboboxContent></ComboboxPortal
          >
        </ComboboxRoot>
      </template>
      <UiSelect
        v-if="selected || email"
        :id="permissionId"
        v-model="role"
        aria-label="Invitation permission"
        class="-ml-2 ps-2 pe-8 md:text-sm pointer-coarse:h-11"
        :disabled="busy"
        :items="roles"
        size="sm"
        :ui="{ trailingIcon: 'text-muted' }"
        variant="ghost"
      />
      <UiButton
        class="pointer-coarse:h-11"
        :disabled="!selected && !email"
        label="Invite"
        :loading="busy"
        type="submit"
      />
    </form>
    <p v-if="notice" class="px-1 text-xs text-muted" role="status">{{ notice }}</p>
    <p v-if="status === 'error'" class="px-1 text-xs text-error" role="alert">
      Couldn't load invitations. <UiButton label="Try again" size="xs" variant="link" @click="refresh()" />
    </p>
    <ul v-if="access.people.length" aria-label="Personal access" class="max-h-36 overflow-y-auto">
      <li v-for="person in access.people" :key="person.id" class="flex items-center gap-2 py-1 pl-1">
        <UiAvatar :alt="person.name" :src="person.image ?? undefined" size="2xs" />
        <span class="min-w-0 flex-1 truncate text-sm">{{ person.name }}</span>
        <span class="text-xs text-muted"
          >{{ person.pending ? "Invited · " : "" }}{{ person.role === "comment" ? "Comment" : "View" }}</span
        >
        <UiButton
          :aria-label="person.pending ? `Cancel invitation for ${person.name}` : `Remove access for ${person.name}`"
          :disabled="busy"
          :label="person.pending ? 'Cancel' : 'Remove'"
          size="xs"
          variant="ghost"
          @click="revoke(person)"
        />
      </li>
    </ul>
  </div>
</template>
