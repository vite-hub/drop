import { createHash } from "node:crypto"
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test"
import { fakeBrowser } from "wxt/testing/fake-browser"
import { createFakeDrop, DROP, NOTES, REDIRECT, type FakeDrop } from "./fake-drop"

let drop: FakeDrop

beforeEach(async () => {
  drop = createFakeDrop()
  vi.stubGlobal("fetch", drop.fetch)
  await fakeBrowser.storage.local.set({ drop: DROP })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const load = async () => ({
  oauth: await import("../lib/oauth"),
  storage: await import("../lib/storage"),
})

/** Links through the fake Drop, keeping the authorization URL the extension opened. */
async function linkOnce(oauth: Awaited<ReturnType<typeof load>>["oauth"]) {
  const opened: string[] = []
  const link = await oauth.link(DROP, {
    redirectUri: REDIRECT,
    launch: async (url) => {
      opened.push(url)
      return drop.approve(url)
    },
  })
  return { link, authorize: new URL(opened[0]!) }
}

describe("link", () => {
  test("registers a public client, asks for the notes resource with PKCE S256, and exchanges the code", async () => {
    const { oauth, storage } = await load()
    const { link, authorize } = await linkOnce(oauth)

    const registration = JSON.parse(drop.requests.find((r) => r.url.endsWith("/oauth2/register"))!.body!)
    expect(registration).toMatchObject({
      redirect_uris: [REDIRECT],
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
    })

    expect(`${authorize.origin}${authorize.pathname}`).toBe(`${DROP}/api/auth/oauth2/authorize`)
    const query = authorize.searchParams
    expect(query.get("response_type")).toBe("code")
    expect(query.get("redirect_uri")).toBe(REDIRECT)
    expect(query.get("code_challenge_method")).toBe("S256")
    expect(query.get("code_challenge")).toMatch(/^[\w-]{43}$/)
    expect(query.get("resource")).toBe(NOTES)
    expect(query.get("scope")?.split(" ")).toEqual(expect.arrayContaining(["openid", "offline_access"]))
    expect(query.get("state")).toBeTruthy()

    // The verifier sent with the code hashes to the challenge in the URL.
    const exchange = new URLSearchParams(drop.requests.find((r) => r.url.endsWith("/oauth2/token"))!.body)
    expect(exchange.get("grant_type")).toBe("authorization_code")
    expect(createHash("sha256").update(exchange.get("code_verifier")!).digest("base64url")).toBe(
      query.get("code_challenge"),
    )
    expect(exchange.get("resource")).toBe(NOTES)

    const { access, ...kept } = link
    expect(kept).toMatchObject({ drop: DROP, name: "Example Reviewer", email: "reviewer@example.com" })
    expect(access.expiresAt).toBeGreaterThan(Date.now() + 250_000)
    expect(await oauth.linked()).toEqual(kept)
    expect(JSON.stringify(await fakeBrowser.storage.local.get(null))).not.toContain(access.token)
    expect(await storage.session.get(`access:${link.id}`)).toEqual(access)
  })

  test("reuses the registered client for the same Drop and redirect URI", async () => {
    const { oauth } = await load()
    await linkOnce(oauth)
    await oauth.unlink()
    await linkOnce(oauth)
    expect(drop.counts.register).toBe(1)
  })

  test("refuses a redirect that comes back with another state", async () => {
    const { oauth } = await load()
    const linking = oauth.link(DROP, {
      redirectUri: REDIRECT,
      launch: async (url) => drop.approve(url).replace(/state=[^&]*/, "state=forged"),
    })
    await expect(linking).rejects.toThrow(oauth.LinkError)
    expect(await oauth.linked()).toBeUndefined()
  })

  test("a pending sign-in cannot restore a deployment after the address changes", async () => {
    const { oauth } = await load()
    const { promise, resolve } = Promise.withResolvers<string>()
    const { promise: opened, resolve: openedWith } = Promise.withResolvers<string>()
    const pending = oauth.link(DROP, {
      redirectUri: REDIRECT,
      launch: (url) => {
        openedWith(url)
        return promise
      },
    })
    const returned = drop.approve(await opened)
    await oauth.setDeployment("https://other.example.com")
    await oauth.setDeployment(DROP)
    resolve(returned)
    await expect(pending).rejects.toThrow(oauth.Unlinked)
    expect(await oauth.linked()).toBeUndefined()
  })
})

describe("refresh", () => {
  test("concurrent callers share one refresh, and the refresh token rotates once", async () => {
    const { oauth, storage } = await load()
    const { link } = await linkOnce(oauth)
    vi.useFakeTimers({ now: link.access.expiresAt - 10_000, toFake: ["Date"] })

    let open!: () => void
    drop.options.refreshGate = new Promise((resolve) => (open = resolve))
    const callers = Array.from({ length: 5 }, () => oauth.accessToken())
    open()
    const tokens = await Promise.all(callers)

    expect(drop.counts.refresh).toBe(1)
    expect(new Set(tokens).size).toBe(1)
    expect(tokens[0]).not.toBe(link.access.token)
    expect((await storage.session.get(`access:${link.id}`))!.token).toBe(tokens[0])
    const renewed = (await oauth.linked())!
    expect(renewed.refreshToken).not.toBe(link.refreshToken)
    expect(renewed.name).toBe("Example Reviewer")

    const form = new URLSearchParams(drop.requests.findLast((r) => r.url.endsWith("/oauth2/token"))!.body)
    expect(form.get("refresh_token")).toBe(link.refreshToken)
    expect(form.get("resource")).toBe(NOTES)
  })

  test("a refresh that answers after Disconnect doesn't link again", async () => {
    const { oauth, storage } = await load()
    const { link } = await linkOnce(oauth)
    vi.useFakeTimers({ now: link.access.expiresAt, toFake: ["Date"] })
    let open!: () => void
    drop.options.refreshGate = new Promise((resolve) => (open = resolve))
    const refreshing = oauth.accessToken()
    await vi.waitFor(() => expect(drop.counts.refresh).toBe(1))
    await oauth.unlink({ revoke: false })
    open()

    await expect(refreshing).rejects.toThrow(oauth.Unlinked)
    expect(await oauth.linked()).toBeUndefined()
    expect(await storage.session.get(`access:${link.id}`)).toBeUndefined()
  })

  test("a fresh access token is returned without a refresh", async () => {
    const { oauth } = await load()
    const { link } = await linkOnce(oauth)
    expect(await oauth.accessToken()).toBe(link.access.token)
    expect(drop.counts.refresh).toBe(0)
  })

  test("a refused refresh (400) unlinks", async () => {
    const { oauth, storage } = await load()
    const { link } = await linkOnce(oauth)
    vi.useFakeTimers({ now: link.access.expiresAt, toFake: ["Date"] })
    drop.revokeAll()
    const unlinked = vi.fn()
    oauth.onUnlink(unlinked)

    await expect(oauth.accessToken()).rejects.toThrow(oauth.Unlinked)
    expect(await oauth.linked()).toBeUndefined()
    expect(await storage.session.get(`access:${link.id}`)).toBeUndefined()
    expect(unlinked).toHaveBeenCalledOnce()
    await expect(oauth.accessToken()).rejects.toThrow(oauth.Unlinked)
  })

  test("a Drop that's down (503) keeps the link", async () => {
    const { oauth } = await load()
    const { link } = await linkOnce(oauth)
    vi.useFakeTimers({ now: link.access.expiresAt, toFake: ["Date"] })
    drop.options.refreshStatus = 503

    const error: unknown = await oauth.accessToken().catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(oauth.LinkError)
    expect(error).not.toBeInstanceOf(oauth.Unlinked)
    const { access: _access, ...kept } = link
    expect(await oauth.linked()).toEqual(kept)
  })
})

test("an existing sign-in survives adding a second Drop, independent refreshes and a default change", async () => {
  const { oauth, storage } = await load()
  const { link } = await linkOnce(oauth)
  const { access, ...legacy } = link
  const team = createFakeDrop("https://team.example.org")
  await fakeBrowser.storage.local.remove("links")
  await fakeBrowser.storage.local.set({ link: legacy, drops: [{ drop: DROP }, { drop: team.drop }] })
  await fakeBrowser.storage.session.set({ access })
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    return (url.origin === team.drop ? team : drop).fetch(input, init)
  })
  const other = await oauth.link(team.drop, { redirectUri: REDIRECT, launch: async (url) => team.approve(url) })
  expect(await storage.local.get("link")).toBeUndefined()
  expect(await oauth.linked()).toEqual(legacy)
  await Promise.all([oauth.refresh(link.id), oauth.refresh(other.id)])
  expect(drop.counts.refresh).toBe(1)
  expect(team.counts.refresh).toBe(1)
  await oauth.setDeployment(team.drop)
  expect((await oauth.linked())?.id).toBe(other.id)
  await oauth.unlink()
  expect(await oauth.linked()).toBeUndefined()
  expect(await oauth.accessToken(link.id)).not.toBe(access.token)
  expect(drop.requests.some((r) => r.url.endsWith("/revoke"))).toBe(false)
})
