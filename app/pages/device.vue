<script setup lang="ts">
import { consentGrants, grantKind } from "#shared/oauth-consent"
import { signInPath } from "#shared/sign-in"

useSeoMeta({ title: "Sign in a terminal", robots: "noindex" })

const route = useRoute()
const auth = useAuthClient()
const { loggedIn, user, signIn, ready: sessionKnown } = useUserSession()
const { data: method } = await useSignInMethod()
const mounted = useMounted()
const ready = computed(() => mounted.value && sessionKnown.value)

const userCode = (textValue(route.query.user_code) ?? "").replaceAll(/[^A-Za-z0-9]/g, "").toUpperCase()
const shown = userCode.length === 8 ? `${userCode.slice(0, 4)}-${userCode.slice(4)}` : userCode

const request = ref<"checking" | "ready" | "invalid">("checking")
const grant = shallowRef<(typeof consentGrants)[keyof typeof consentGrants]>()
const agentName = ref("A command on your computer")
const pending = ref<"github" | "allow" | "deny" | null>(null)
const finished = ref<"allowed" | "denied">()
const error = ref("")

watch(
  [ready, loggedIn],
  async ([isReady, isSignedIn]) => {
    if (!isReady || !isSignedIn || request.value !== "checking") return
    const { data } = userCode ? await auth.device({ query: { user_code: userCode } }) : { data: null }
    if (data?.status !== "pending" || !data.client_id) return void (request.value = "invalid")
    grant.value = consentGrants[grantKind(data.resource)]
    const { data: client } = await auth.oauth2.publicClient({ query: { client_id: data.client_id } })
    if (client?.client_name) agentName.value = client.client_name
    request.value = "ready"
  },
  { immediate: true },
)

async function signInWithGitHub() {
  pending.value = "github"
  error.value = ""
  try {
    if (method.value?.proxy)
      return void (await navigateTo(signInPath(route.fullPath, { proxy: true }), { external: true }))
    const { error: failure } = await signIn.social({ provider: "github", callbackURL: route.fullPath })
    if (failure) throw new Error(failure.message || "Couldn't start GitHub sign-in.")
  } catch (cause) {
    reportClientError("device-signin", cause)
    error.value = errorText(cause)
    pending.value = null
  }
}

async function answer(allow: boolean) {
  pending.value = allow ? "allow" : "deny"
  error.value = ""
  try {
    const { error: failure } = allow ? await auth.device.approve({ userCode }) : await auth.device.deny({ userCode })
    if (failure) throw new Error(failure.error_description || "That didn't work. Start again from your terminal.")
    finished.value = allow ? "allowed" : "denied"
  } catch (cause) {
    reportClientError("device-answer", cause)
    error.value = errorText(cause)
  }
  pending.value = null
}
</script>

<template>
  <main class="grid min-h-dvh place-items-center bg-default px-4 py-12">
    <div class="w-full max-w-sm">
      <NuxtLink
        class="mb-8 flex items-center justify-center gap-2 font-semibold tracking-tight text-highlighted"
        to="/"
      >
        <DropMark class="h-5 w-7" />Drop
      </NuxtLink>

      <div class="rounded-xl border border-default bg-default p-6">
        <template v-if="!userCode || request === 'invalid'">
          <h1 class="text-lg font-semibold tracking-tight text-highlighted">This link has expired</h1>
          <p class="mt-2 text-sm leading-relaxed text-muted">
            Run <code class="font-mono">drop-inbox login</code> again in your terminal. It prints a fresh link.
          </p>
        </template>

        <template v-else-if="!ready || (loggedIn && request === 'checking')">
          <UiSkeleton class="h-6 w-2/3" />
          <UiSkeleton class="mt-3 h-4 w-full" />
          <UiSkeleton class="mt-6 h-9 w-full" />
        </template>

        <template v-else-if="!loggedIn">
          <h1 class="text-lg font-semibold tracking-tight text-highlighted">Sign in a terminal to Drop</h1>
          <p class="mt-2 text-sm leading-relaxed text-muted">
            Sign in to review the permissions this terminal is requesting.
          </p>
          <UiButton
            block
            class="mt-6"
            icon="i-simple-icons-github"
            label="Sign in with GitHub"
            :loading="pending === 'github'"
            @click="signInWithGitHub"
          />
        </template>

        <template v-else-if="finished">
          <h1 class="text-lg font-semibold tracking-tight text-highlighted">
            {{ finished === "allowed" ? "You can close this page" : "Denied" }}
          </h1>
          <p class="mt-2 text-sm leading-relaxed text-muted">
            {{
              finished === "allowed" ? "The terminal signs in within a few seconds." : "The terminal was not signed in."
            }}
          </p>
        </template>

        <template v-else-if="grant">
          <h1 class="text-lg leading-snug font-semibold tracking-tight text-highlighted">
            {{ grant.title(agentName) }}
          </h1>
          <ul class="mt-3 list-disc space-y-1 pl-5 text-sm">
            <li v-for="item in grant.items" :key="item">{{ item }}</li>
          </ul>
          <p class="mt-3 text-sm leading-relaxed text-muted">
            It acts as {{ user?.email ?? user?.name ?? "you" }}. Allow it only if you just ran
            <code class="font-mono">drop-inbox login</code> and the terminal shows this code.
          </p>
          <p class="mt-4 rounded-lg bg-muted p-4 text-center font-mono text-2xl font-semibold tracking-[0.2em]">
            {{ shown }}
          </p>
          <p class="mt-4 text-xs leading-relaxed text-muted">You can disconnect it any time on the Agents page.</p>
          <div class="mt-6 grid grid-cols-2 gap-2">
            <UiButton
              block
              label="Deny"
              variant="outline"
              :disabled="pending !== null || request !== 'ready'"
              :loading="pending === 'deny'"
              @click="answer(false)"
            />
            <UiButton
              block
              label="Allow"
              :disabled="pending !== null || request !== 'ready'"
              :loading="pending === 'allow'"
              @click="answer(true)"
            />
          </div>
        </template>

        <p v-if="error" class="mt-4 text-sm text-error" role="alert">{{ error }}</p>
      </div>
    </div>
  </main>
</template>
