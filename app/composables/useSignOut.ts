import { forgetInboxCopy } from "../lib/inbox-storage.client"
import { RETURNING_COOKIE } from "#shared/sign-in"

export function useSignOut() {
  const { signOut } = useUserSession()
  const returning = useCookie(RETURNING_COOKIE)
  const outbox = useCommentsOutbox()
  const confirm = useConfirm()
  return async () => {
    const account = outbox.account.value
    const count = outbox.entries.value.length
    if (count) {
      const discard = await confirm({
        title: `Discard ${count} unsent ${count === 1 ? "comment" : "comments"} and sign out?`,
        confirmLabel: "Sign out",
        destructive: true,
      })
      if (!discard) return
      await outbox.clear(account)
    }
    await duringSessionChange(async () => {
      if (account) await forgetInboxCopy(undefined, account)
      await signOut()
    })
    returning.value = null
    await navigateTo("/home")
    clearNuxtData()
  }
}
