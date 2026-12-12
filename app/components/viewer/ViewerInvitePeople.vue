<script setup lang="ts">
import type { AccessPerson, AccessRole } from "#shared/inbox"

const props = defineProps<{ dropId: string }>()
const notify = useNotify()
const inputId = useId()
const inputKey = ref(0)
const term = ref("")
const selected = shallowRef<AccessPerson>()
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
    inputKey.value++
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
        <UAvatar :alt="selected.name" :src="selected.image ?? undefined" size="2xs" />
        <span class="min-w-0 text-sm wrap-anywhere">{{ selected.name }}</span>
        <UButton
          aria-label="Change recipient"
          class="ml-auto shrink-0"
          color="neutral"
          :disabled="busy"
          icon="i-mingcute-close-line"
          size="xs"
          variant="ghost"
          @click="selected = undefined"
        />
      </div>
      <template v-else>
        <label :for="inputId" class="sr-only">Invite by name or account email</label>
        <UInputMenu
          :id="inputId"
          :key="inputKey"
          v-model="selected"
          v-model:search-term="term"
          class="min-w-0 flex-1"
          :class="{ 'basis-full': email }"
          color="success"
          :disabled="busy"
          ignore-filter
          :items="suggestions"
          label-key="name"
          :loading="searching === 'pending'"
          :maxlength="254"
          placeholder="Name or account email"
          :reset-search-term-on-blur="false"
          :spellcheck="false"
          :trailing="false"
          :ui="{
            base: 'h-9 text-base focus-visible:outline-green-600/20 focus-visible:ring-green-600 md:text-sm pointer-coarse:h-11',
          }"
        >
          <template #item="{ item }">
            <UAvatar :alt="item.name" :src="item.image ?? undefined" size="2xs" />
            <span class="min-w-0 truncate">{{ item.name }}</span>
            <span
              v-if="item.id && suggestions.some((other) => other.name === item.name && other.id !== item.id)"
              class="ml-auto font-mono text-xs text-muted"
              >{{ item.id }}</span
            >
          </template>
          <template #empty>Enter their full Drop email address</template>
        </UInputMenu>
      </template>
      <USelect
        v-if="selected || email"
        v-model="role"
        aria-label="Invitation permission"
        class="-ml-2 ps-2 pe-8 md:text-sm pointer-coarse:h-11"
        color="neutral"
        :disabled="busy"
        :items="roles"
        size="sm"
        :ui="{ trailingIcon: 'text-muted' }"
        variant="ghost"
      />
      <UButton
        class="bg-green-700 text-white hover:bg-green-800 disabled:bg-green-100 disabled:text-green-800 disabled:opacity-100 pointer-coarse:h-11 dark:disabled:bg-green-950 dark:disabled:text-green-300"
        color="success"
        :disabled="!selected && !email"
        label="Invite"
        :loading="busy"
        type="submit"
      />
    </form>
    <p v-if="notice" class="px-1 text-xs text-muted" role="status">{{ notice }}</p>
    <p v-if="status === 'error'" class="px-1 text-xs text-error" role="alert">
      Couldn't load invitations. <UButton label="Try again" size="xs" variant="link" @click="refresh()" />
    </p>
    <ul v-if="access.people.length" aria-label="Personal access" class="max-h-36 overflow-y-auto">
      <li v-for="person in access.people" :key="person.id" class="flex items-center gap-2 py-1 pl-1">
        <UAvatar :alt="person.name" :src="person.image ?? undefined" size="2xs" />
        <span class="min-w-0 flex-1 truncate text-sm">{{ person.name }}</span>
        <span class="text-xs text-muted"
          >{{ person.pending ? "Invited · " : "" }}{{ person.role === "comment" ? "Comment" : "View" }}</span
        >
        <UButton
          :aria-label="person.pending ? `Cancel invitation for ${person.name}` : `Remove access for ${person.name}`"
          color="neutral"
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
