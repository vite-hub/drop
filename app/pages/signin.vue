<script setup lang="ts">
import { signInPath } from "#shared/sign-in"

useSeoMeta({ title: "Sign in", robots: "noindex, nofollow" })

const [{ data: me }, { data: method }] = await Promise.all([useMe(), useSignInMethod()])
const { next, signIn } = useGitHubSignIn()
const { signOut } = useUserSession()
const pending = ref(false)
const { query } = useRoute()
const error = ref(
  query.error === "state_mismatch"
    ? "That sign-in expired. Sign in again."
    : query.error
      ? "GitHub sign-in didn't finish. Try again."
      : "",
)
const dev = import.meta.dev
const shareUnsaved = query.share === "unsaved"
const leave = (url: string) => navigateTo(url, { external: true })

async function connect() {
  pending.value = true
  error.value = ""
  const switchingProxyAccount = method.value?.proxy && !!me.value
  reportSignInClicked(method.value?.proxy ? "proxy" : "github")
  if (me.value) reportClientEvent({ event: "signin.switch_account" })
  try {
    if (method.value?.proxy) {
      const start = signInPath(next.value, { proxy: true })
      await (switchingProxyAccount
        ? duringSessionChange(() => switchProxyAccount(start, { signOut, navigate: leave }))
        : leave(start))
      return
    }
    if (me.value) {
      const result = await duringSessionChange(() => signOut())
      if (result.error)
        throw answerError(result.error.message ?? "Couldn't sign out.", result.error.status, answerCode(result.error))
      clearNuxtData()
    }
    const result = await signIn.social({
      provider: "github",
      callbackURL: next.value,
      additionalParams: { prompt: "select_account" },
    })
    if (result.error)
      throw answerError(
        result.error.message ?? "Couldn't start GitHub sign-in.",
        result.error.status,
        answerCode(result.error),
      )
  } catch (cause) {
    reportClientError(
      switchingProxyAccount ? "signin-switch" : "signin",
      cause instanceof SwitchSignOutError ? cause.cause : cause,
    )
    error.value = errorText(cause)
    pending.value = false
  }
}
</script>

<template>
  <main class="grid min-h-dvh place-items-center bg-default px-4 py-12">
    <div class="w-full max-w-sm">
      <NuxtLink class="mb-8 flex justify-center gap-2 font-semibold text-highlighted" to="/"
        ><DropMark class="h-5 w-7" />Drop</NuxtLink
      >
      <div class="rounded-xl border border-default bg-default p-6">
        <h1 class="text-lg font-semibold tracking-tight text-highlighted">
          {{ me ? "Choose your Drop account" : "Sign in to Drop" }}
        </h1>
        <p v-if="me" class="mt-2 text-sm text-muted">
          Signed in as <span class="font-medium text-highlighted">{{ me.email }}</span>.
        </p>
        <p v-if="shareUnsaved" class="mt-2 text-sm text-pretty text-error" role="alert">
          What you shared wasn't saved because you were signed out. Sign in, then share it again.
        </p>
        <p class="mt-2 text-sm text-pretty text-muted">
          Use the account your agent connects with. Private drops belong to it.
        </p>
        <UiButton
          block
          class="mt-6"
          icon="i-simple-icons-github"
          :label="me ? 'Use another GitHub account' : 'Sign in with GitHub'"
          :loading="pending"
          @click="connect"
        />
        <UiButton
          v-if="me"
          block
          class="mt-2"
          label="Continue with this account"
          :to="next"
          variant="outline"
          :disabled="pending"
        />
        <p v-if="error" class="mt-4 text-sm text-error" role="alert">{{ error }}</p>
      </div>
      <DevSignIn v-if="dev && !me" class="mt-4" />
    </div>
  </main>
</template>
