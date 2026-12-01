import assert from "node:assert/strict"
import { test, vi } from "vite-plus/test"
import { effectScope, onScopeDispose, ref } from "vue"
import { spokenText, useDictation } from "../../app/composables/useDictation.ts"

const results = (...said) => said.map((transcript) => [{ transcript }])

test("dictation joins each result into one answer, interim words included", () => {
  assert.equal(spokenText(results("Merge it", " but add a test")), "Merge it but add a test")
  assert.equal(spokenText(results("Merge it", "")), "Merge it")
  assert.equal(spokenText([]), "")
})

test("dictation preserves distinct result slots even when they share a prefix", () => {
  assert.equal(
    spokenText(results("Hold, please", " Hold, please, until CI is green")),
    "Hold, please Hold, please, until CI is green",
  )
  assert.equal(spokenText(results("Wait", "Wait")), "Wait Wait")
})

test("Stop accepts a final revision, but ended, cancelled, and replaced sessions cannot write", () => {
  const engines = []
  class Recognizer extends EventTarget {
    constructor() {
      super()
      engines.push(this)
    }
    start() {}
    stop = vi.fn()
    abort = vi.fn(() => this.say("Synchronous stale result"))
    say(...words) {
      this.dispatchEvent(Object.assign(new Event("result"), { results: results(...words) }))
    }
  }
  for (const [name, value] of Object.entries({
    window: { SpeechRecognition: Recognizer },
    ref,
    onScopeDispose,
    useSupported: (check) => ref(check()),
  }))
    vi.stubGlobal(name, value)

  const scope = effectScope()
  try {
    const dictation = scope.run(useDictation)
    const write = vi.fn()
    assert.equal(dictation.start(write), true)
    engines[0].say("Please", "try")
    dictation.stop()
    assert.equal(engines[0].stop.mock.calls.length, 1)
    engines[0].say("Please", "try again")
    engines[0].dispatchEvent(new Event("end"))
    engines[0].say("After end")

    dictation.start(write)
    dictation.cancel()
    assert.equal(dictation.listening.value, false)
    assert.equal(engines[1].abort.mock.calls.length, 1)
    engines[1].say("After cancel")

    dictation.start(write)
    dictation.start(write)
    engines[2].say("After replacement")
    engines[3].say("New session")
    scope.stop()
    engines[3].say("After disposal")
    assert.deepEqual(write.mock.calls.flat(), ["Please try", "Please try again", "New session"])
  } finally {
    scope.stop()
    vi.unstubAllGlobals()
  }
})
