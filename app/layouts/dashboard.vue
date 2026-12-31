<script setup lang="ts">
import { promiseTimeout } from "@vueuse/core"
import { RETURNING_COOKIE } from "#shared/sign-in"

const props = defineProps<{ docs?: boolean }>()
const route = useRoute()
const open = useMobileSidebar()
const search = usePaletteOpener()
const paletteOpen = usePaletteOpen()
const paletteLoaded = ref(paletteOpen.value)
watch(
  paletteOpen,
  (now) => {
    if (now) paletteLoaded.value = true
  },
  { immediate: true },
)
const { loaded: shortcutsLoaded } = useShortcutsModal()
const at = (path: string) => route.path === path || route.path.startsWith(`${path}/`)
const close = () => (open.value = false)
const { version } = useRuntimeConfig().public
const accountMenu = useTemplateRef("accountMenu")
const { toggle } = useSidebarHidden()
const onLink = useOpenedOnLink()
watch(
  () => route.name,
  (name) => name !== "d-id-slug" && (onLink.value = false),
)
defineShortcuts({ meta_k: search, ...(props.docs ? {} : { meta_b: toggle }) })
providePaletteContext()

const onDrops = computed(() => route.path === "/drops" && route.query.tab !== "with-me")
const onShared = computed(() => route.path === "/drops" && route.query.tab === "with-me")
const teamOpen = ref(true)
const { data: me } = useMe()
const returning = useCookie(RETURNING_COOKIE, { maxAge: 60 * 60 * 24 * 365, sameSite: "lax" })
if (me.value && !returning.value) returning.value = "1"
const team = computed(() => me.value?.mode === "team")
const teams = computed(() => me.value?.teams ?? null)
const { total: dropCount } = useSidebarDrops()
const { data: shared, status: sharedStatus, refresh: refreshShared } = useSharedWithMe()
const inbox = useInbox()
const withMe = computed(() => (team.value ? shared.value : shared.value.filter((drop) => !drop.team)))
const admin = computed(() => me.value?.role === "admin")
const workspace = computed(() => [
  {
    label: "Agents",
    icon: "i-mingcute-sparkles-line",
    activeIcon: "i-mingcute-sparkles-fill",
    to: "/agents",
    active: at("/agents") || at("/approve"),
  },
  ...(admin.value || me.value?.skills
    ? [
        {
          label: "Skills",
          icon: "i-mingcute-plugin-2-line",
          activeIcon: "i-mingcute-plugin-2-fill",
          to: "/skills",
          active: at("/skills"),
        },
      ]
    : []),
  ...(me.value?.consoleUsers
    ? [
        {
          label: "Console",
          icon: "i-mingcute-settings-3-line",
          activeIcon: "i-mingcute-settings-3-fill",
          to: me.value.consoleUsers,
          target: "_blank",
          active: false,
        },
      ]
    : []),
  ...(me.value?.homeLink
    ? [
        {
          label: me.value.homeLink.label,
          icon: "i-mingcute-home-4-line",
          activeIcon: "i-mingcute-home-4-fill",
          to: me.value.homeLink.href,
          external: true,
          active: false,
        },
      ]
    : []),
])

function toggleTeam() {
  teamOpen.value = !teamOpen.value
  if (teamOpen.value && sharedStatus.value === "error") void refreshShared()
}

const pane = ref<"main" | "docs">(props.docs ? "docs" : "main")
const slide = ref<"forward" | "back">("forward")
const SLIDE_MS = 220
const motion = usePreferredReducedMotion()
async function openDocs() {
  slide.value = "forward"
  pane.value = "docs"
  if (props.docs) return
  await promiseTimeout(motion.value === "reduce" ? 0 : SLIDE_MS)
  if (pane.value === "docs") await navigateTo("/docs")
}
const preloadDocs = () => void preloadRouteComponents("/docs")
function leaveDocs() {
  slide.value = "back"
  pane.value = "main"
}
</script>

<template>
  <Workspace>
    <WorkspaceSidebar :docs="docs">
      <template #header>
        <NuxtLink class="flex items-center gap-2" to="/drops" @click="close">
          <DropMark class="h-4 w-6" />
          <span class="text-sm font-semibold tracking-tight">Drop</span>
        </NuxtLink>
        <UiTooltip text="What's new">
          <NuxtLink
            class="label-mono rounded-sm border border-default px-1 leading-4 tracking-normal normal-case transition-colors hover:text-highlighted"
            to="/docs/changelog"
            @click="close"
            >v{{ version }}</NuxtLink
          >
        </UiTooltip>
        <UiTooltip v-if="!docs" :kbds="['meta', 'b']" text="Hide sidebar">
          <UiButton
            aria-label="Hide sidebar"
            class="-mr-2 ml-auto"
            size="sm"
            variant="ghost"
            icon="i-mingcute-layout-left-line"
            @click="open ? close() : toggle()"
          />
        </UiTooltip>
      </template>

      <UiButton
        class="mb-2 w-full text-muted"
        variant="outline"
        icon="i-mingcute-search-line"
        label="Search"
        size="sm"
        @click="
          close();
          search()
        "
        ><template #trailing
          ><span class="ml-auto flex gap-1"><UiKbd value="meta" /><UiKbd value="K" /></span></template
      ></UiButton>

      <div class="relative -mx-2 flex min-h-0 flex-1 overflow-hidden">
        <Transition :name="`sidebar-${slide}`">
          <div v-if="pane === 'main'" key="main" class="flex min-h-0 w-full min-w-0 flex-col bg-muted px-2">
            <nav aria-label="Main" class="-mx-2 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2">
              <template v-if="team">
                <SidebarItem
                  active-icon="i-mingcute-group-2-fill"
                  :active="onShared"
                  :count="withMe.length"
                  icon="i-mingcute-group-2-line"
                  label="Team"
                  to="/drops?tab=with-me"
                  @navigate="close"
                >
                  <button
                    :aria-expanded="teamOpen"
                    :aria-label="teamOpen ? 'Collapse team folders' : 'Expand team folders'"
                    class="relative grid size-6 cursor-pointer place-items-center rounded-sm text-dimmed before:absolute before:-inset-1 hover:bg-accented hover:text-highlighted"
                    type="button"
                    @click="toggleTeam"
                  >
                    <Icon
                      name="i-mingcute-right-line"
                      class="size-3.5 motion-safe:transition-transform duration-150"
                      :class="teamOpen && 'rotate-90'"
                    />
                  </button>
                </SidebarItem>
                <div v-if="teamOpen" class="ml-3.5 border-l border-default pl-2">
                  <TeamTree :shared="shared" :pending="sharedStatus === 'pending'" @navigate="close" />
                </div>
              </template>
              <SidebarItem
                active-icon="i-mingcute-layers-fill"
                :active="onDrops"
                :count="dropCount"
                icon="i-mingcute-layers-line"
                :label="team ? 'My drops' : 'Drops'"
                to="/drops"
                @navigate="close"
              >
                <SidebarNew @navigate="close" />
              </SidebarItem>
              <SidebarItem
                active-icon="i-mingcute-inbox-fill"
                :active="at('/inbox')"
                alert
                :count="inbox.unread.value"
                count-label="unread"
                icon="i-mingcute-inbox-line"
                label="Inbox"
                to="/inbox"
                @navigate="close"
              />
              <SidebarItem
                v-if="!team"
                active-icon="i-mingcute-folder-open-fill"
                :active="onShared"
                :count="withMe.length"
                icon="i-mingcute-folder-open-line"
                label="Shared with me"
                to="/drops?tab=with-me"
                @navigate="close"
              />
              <template v-if="teams">
                <SidebarItem
                  active-icon="i-mingcute-group-2-fill"
                  :active="route.path === '/teams'"
                  :count="teams.length"
                  icon="i-mingcute-group-2-line"
                  label="Teams"
                  to="/teams"
                  @navigate="close"
                />
                <div v-for="item in teams" :key="item.id" class="ml-3.5 border-l border-default pl-2">
                  <NuxtLink
                    class="flex h-7 items-center rounded-md px-2 text-xs font-medium text-muted hover:bg-accented/60 hover:text-highlighted"
                    :class="at(`/teams/${item.id}`) && 'text-highlighted'"
                    :to="`/teams/${item.id}`"
                    @click="close"
                    >{{ item.name }}</NuxtLink
                  >
                  <TeamTree :team="item.id" :shared="shared" :pending="sharedStatus === 'pending'" @navigate="close" />
                </div>
              </template>
            </nav>

            <div class="flex flex-col gap-0.5 border-t border-default pt-2">
              <SidebarItem v-for="link in workspace" :key="link.to" v-bind="link" @navigate="close" />
              <SidebarItem
                active-icon="i-mingcute-book-6-fill"
                :active="!!docs"
                icon="i-mingcute-book-6-line"
                label="Docs"
                trailing-icon="i-mingcute-right-line"
                @focusin="preloadDocs"
                @navigate="openDocs"
                @pointerenter="preloadDocs"
              />
            </div>
          </div>

          <div v-else key="docs" class="sidebar-pane-docs relative z-10 flex min-h-0 w-full min-w-0 bg-muted">
            <div class="w-full overflow-y-auto px-2 pb-2">
              <SidebarItem
                active-icon="i-mingcute-arrow-left-line"
                :active="false"
                icon="i-mingcute-arrow-left-line"
                label="Back"
                @navigate="leaveDocs"
              />
              <DocsNav class="mt-4" @navigate="close" />
            </div>
          </div>
        </Transition>
      </div>

      <template #footer>
        <ClientOnly><SidebarUsage /></ClientOnly>
        <UpdateReady />
        <WhatsNew :restore-focus="() => accountMenu?.focus()" />
        <UserMenu ref="accountMenu" />
      </template>
    </WorkspaceSidebar>

    <slot />

    <LazySearchPalette v-if="paletteLoaded" />
    <LazyShortcutsModal v-if="shortcutsLoaded" />
  </Workspace>
</template>
