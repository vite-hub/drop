import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { transpileModule } from "typescript"
import { test, vi } from "vite-plus/test"
import { computed, shallowRef } from "vue"
import { keys } from "../../app/utils/keys.ts"

function row(file, field, end, context) {
  const source = readFileSync(new URL(`../../app/components/${file}.vue`, import.meta.url), "utf8")
  const viewer = source.split("\n").find((line) => line.startsWith("const { data: me }"))
  const value = source.slice(source.indexOf(`const ${field} =`), source.indexOf(end))
  const setup = new Function(
    ...Object.keys(context),
    "computed",
    "keys",
    "useNuxtData",
    "useMe",
    transpileModule(`${viewer}\n${value}`, {}).outputText + `\nreturn ${field}`,
  )
  const data = shallowRef(null)
  const useMe = vi.fn(() => ({ data }))
  const useNuxtData = (key) => {
    assert.equal(key, keys.me)
    return { data }
  }
  const result = setup(...Object.values(context), computed, keys, useNuxtData, useMe)
  assert.equal(useMe.mock.calls.length, 0)
  return { data, result }
}

test("tree actions follow the dashboard role without starting an account read", () => {
  const tree = (drop) => row("DropTreeItem", "changeable", "const { rename", { props: { drop } })
  const { data, result } = tree({ teamFolder: true })
  assert.equal(result.value, false)
  data.value = { role: "admin" }
  assert.equal(result.value, true)
  data.value = { role: "member" }
  assert.equal(result.value, false)
  assert.equal(tree({ owner: "another" }).result.value, false)
  assert.equal(tree({}).result.value, true)
})

test("Inbox mentions follow the current viewer without starting an account read", () => {
  const { data, result } = row("inbox/InboxRow", "mention", "const label =", {
    item: { kind: "mention", body: "@Ada hello" },
  })
  data.value = { name: "Ada" }
  assert.equal(result.value, "Ada")
  data.value = { name: "Ben" }
  assert.equal(result.value, undefined)
})

test("webhook managers follow the current viewer without starting an account read", () => {
  const { data, result } = row("webhooks/WebhookCard", "manager", "const manages =", {
    webhook: { managerId: "a" },
    people: { a: "Ada" },
  })
  data.value = { id: "a" }
  assert.equal(result.value, "you")
  data.value = { id: "b" }
  assert.equal(result.value, "Ada")
})
