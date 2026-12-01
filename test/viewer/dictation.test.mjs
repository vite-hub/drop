import assert from "node:assert/strict"
import { test } from "vite-plus/test"
import { spokenText } from "../../app/composables/useDictation.ts"

const results = (...said) => said.map((transcript) => [{ transcript }])

test("dictation joins each result into one answer, interim words included", () => {
  assert.equal(spokenText(results("Merge it", " but add a test")), "Merge it but add a test")
  assert.equal(spokenText(results("Merge it", "")), "Merge it")
  assert.equal(spokenText([]), "")
})

test("dictation keeps one copy when Chrome on Android repeats the utterance in each result", () => {
  assert.equal(spokenText(results("merge", "merge it", "Merge it but add a test")), "Merge it but add a test")
})
