import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { transpileModule } from "typescript"
import { test, vi } from "vite-plus/test"
import { computed, shallowRef } from "vue"
import { keys } from "../../app/utils/keys.ts"

const source = readFileSync(new URL("../../app/components/DropTreeItem.vue", import.meta.url), "utf8")
const permissions = source.slice(source.indexOf("const { data: me }"), source.indexOf("const { rename"))
const setup = new Function(
  "props",
  "computed",
  "keys",
  "useNuxtData",
  "useMe",
  transpileModule(permissions, {}).outputText + "\nreturn changeable",
)

test("tree rows follow the dashboard viewer without restarting a pending account read", () => {
  const data = shallowRef(null)
  const useMe = vi.fn(() => ({ data }))
  const useNuxtData = (key) => {
    assert.equal(key, keys.me)
    return { data }
  }
  const row = (drop) => setup({ drop }, computed, keys, useNuxtData, useMe)
  const team = row({ teamFolder: true })
  const shared = row({ owner: "another" })
  const own = row({})
  assert.equal(useMe.mock.calls.length, 0)
  assert.equal(team.value, false)
  data.value = { role: "admin" }
  assert.equal(team.value, true)
  assert.equal(shared.value, false)
  data.value = { role: "member" }
  assert.equal(team.value, false)
  assert.equal(own.value, true)
})
