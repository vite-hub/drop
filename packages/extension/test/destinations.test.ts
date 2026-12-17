import { expect, test } from "vite-plus/test"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { dropFor, ruleAddress } from "../lib/destinations"
import { DEFAULT_DROP } from "../lib/deployment"

test("a page overrides a site, then a wildcard, then the default Drop", async () => {
  const site = "https://tickets.example.org"
  const team = "https://drop.example.org"
  const other = "https://other.example.org"
  await fakeBrowser.storage.local.set({
    rules: { "https://*.example.org": other, [site]: team, [site + "/mine"]: DEFAULT_DROP },
  })
  expect(await dropFor(new URL(site + "/mine?key=private#top"))).toBe(DEFAULT_DROP)
  expect(await dropFor(new URL(site + "/mine/2"))).toBe(team)
  expect(await dropFor(new URL("https://docs.example.org"))).toBe(other)
  for (const host of ["tickets.example.org.evil.test", "a.b.example.org", "example.org", "tickets.example.org:8080"])
    expect(await dropFor(new URL("https://" + host))).toBe(DEFAULT_DROP)
})

test("rules save only a site or an exact path, including the homepage", () => {
  expect(ruleAddress(" Tickets.Example.org ")).toBe("https://tickets.example.org")
  expect(ruleAddress("https://tickets.example.org/")).toBe("https://tickets.example.org/")
  expect(ruleAddress("tickets.example.org/42?token=secret#note")).toBe("https://tickets.example.org/42")
  expect(ruleAddress("*.example.org")).toBe("https://*.example.org")
  expect(ruleAddress("http://localhost:3000")).toBe("http://localhost:3000")
  for (const invalid of ["", "ftp://example.org", "user:pass@example.org", "*.example.org/page", "http://example.org"])
    expect(ruleAddress(invalid)).toBeUndefined()
})
