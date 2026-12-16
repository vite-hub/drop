import assert from "node:assert/strict"
import { find } from "linkifyjs"
import { test } from "vite-plus/test"
import { commentPasteBody } from "vite-hub/ui/headless"

const readCommentPaste = new Function(`return (${commentPasteBody.toString()})`)()

const paste = (text) => readCommentPaste({ files: [], getData: (type) => (type === "text/plain" ? text : "") }, find)

test("explicit relative paths in plain feedback are not web links", () => {
  for (const text of ["Update ./README.md with the new setup steps", "Check `../docs/README.md` first"])
    assert.equal(paste(text), text)
  for (const text of ["See example.org/help", "Check ./README.md and example.org/help", "See [README](./README.md)"])
    assert.equal(paste(text), undefined)
})
