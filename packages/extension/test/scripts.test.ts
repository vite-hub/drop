import { expect, test } from "vite-plus/test"
import { scripts } from "../package.json"

// tsconfig.json extends .wxt/tsconfig.json, which is not in git. A copy of the checkout that never ran
// the install scripts has no .wxt, and then no test file loads.
test.each(["test", "typecheck"] as const)("`pnpm %s` writes WXT's generated config first", (name) => {
  expect(scripts[name]).toMatch(/^wxt prepare && /)
})
