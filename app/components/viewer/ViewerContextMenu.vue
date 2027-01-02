<script setup lang="ts">
import {
  ContextMenuContent,
  ContextMenuPortal,
  ContextMenuRadioGroup,
  ContextMenuRadioItem,
  ContextMenuRoot,
  ContextMenuTrigger,
} from "reka-ui"
import type { DropDetail } from "#shared/types"
import type { DropdownMenuItem } from "~/utils/controls"

const { drop } = defineProps<{ drop: DropDetail; before: DropdownMenuItem[]; after: DropdownMenuItem[][] }>()
const open = ref(false)
const access = useShareAccess(
  () => drop,
  () => open.value,
)
const { own, items, withTeam, saving, failure, pick } = access
watch(open, (now) => now && (failure.value = undefined))

const trigger = useTemplateRef<HTMLElement>("trigger")
function openAt(clientX: number, clientY: number) {
  trigger.value?.dispatchEvent(new PointerEvent("contextmenu", { bubbles: false, cancelable: true, clientX, clientY }))
}
defineExpose({ openAt })

const ownLetters = (event: KeyboardEvent) =>
  event.key.length === 1 && !event.metaKey && !event.ctrlKey && !event.altKey && event.stopPropagation()
</script>

<template>
  <ContextMenuRoot @update:open="open = $event">
    <ContextMenuTrigger as-child><span ref="trigger" aria-hidden="true" class="hidden" /></ContextMenuTrigger>
    <ContextMenuPortal>
      <ContextMenuContent
        aria-label="Document"
        class="max-h-[var(--reka-context-menu-content-available-height)] w-80 overflow-y-auto p-1"
        :class="floatingPanel"
        :collision-padding="8"
        @keydown="ownLetters"
      >
        <template v-if="before.length">
          <UiMenuRows context :items="before" />
          <div role="separator" class="my-1 border-t border-default" />
        </template>
        <div v-if="drop.isOwner" class="p-2">
          <p class="mb-2 text-sm font-medium text-highlighted">Share</p>
          <ShareAccess :access="access" :drop="drop">
            <template #options="{ description }">
              <ContextMenuRadioGroup
                aria-label="Who can open it"
                :aria-busy="saving"
                :aria-describedby="description"
                class="grid gap-y-0.5 rounded-[10px] bg-muted p-[3px] ring ring-default ring-inset"
                :class="withTeam && 'grid-cols-3'"
                :model-value="own"
                :style="withTeam ? undefined : { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }"
              >
                <ContextMenuRadioItem
                  v-for="item in items"
                  :key="item.value"
                  class="flex h-7.5 cursor-pointer items-center justify-center rounded-[7px] px-1 text-xs font-medium whitespace-nowrap text-muted outline-none data-highlighted:text-highlighted data-highlighted:ring data-highlighted:ring-accented data-[state=checked]:bg-default data-[state=checked]:text-highlighted data-[state=checked]:shadow-xs dark:data-[state=checked]:bg-elevated"
                  :value="item.value"
                  @select.prevent="pick(item.value)"
                >
                  {{ item.label }}
                </ContextMenuRadioItem>
              </ContextMenuRadioGroup>
            </template>
          </ShareAccess>
        </div>
        <UiMenuRows context :items="after" />
      </ContextMenuContent>
    </ContextMenuPortal>
  </ContextMenuRoot>
</template>
