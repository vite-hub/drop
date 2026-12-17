import { bootWebContainer, unpackArchive } from "@vite-hub/web-container"
import { vivari } from "@vite-hub/web-container/vivari"
import { SERVER_APP_BASE } from "../../shared/server-app"
import { APP_ARCHIVE_PATH, type AppServer } from "../../shared/types"

const GRANT = "drop-grant"
const STARTED = "drop-started"
const OUTPUT_LIMIT = 20_000

const status = document.querySelector<HTMLElement>("#status")!
const frame = document.querySelector<HTMLIFrameElement>("#app")!

// The grant comes in the address once, from the viewer or the launch link, and stays for reloads of this tab. It
// follows the app's own fragment, as in `/docs#pricing#grant=...`.
const [, fragment, linked] = /^(.*)#grant=([^#]+)$/.exec(location.hash) ?? []
if (linked) {
  sessionStorage.setItem(GRANT, decodeURIComponent(linked))
  history.replaceState(null, "", location.pathname + location.search + fragment)
}

function show(state: "failed" | "idle" | "refused", message: string, output?: string) {
  frame.hidden = true
  status.hidden = false
  status.dataset.state = state
  const parts: Node[] = []
  parts.push(Object.assign(document.createElement("p"), { textContent: message }))
  if (output) parts.push(Object.assign(document.createElement("pre"), { textContent: output }))
  if (state === "failed" || state === "idle") {
    const button = Object.assign(document.createElement("button"), {
      type: "button",
      textContent: state === "idle" ? "Start" : "Restart",
    })
    button.addEventListener("click", () => {
      sessionStorage.setItem(STARTED, "1")
      location.reload()
    })
    parts.push(button)
  }
  status.replaceChildren(...parts)
}

async function start(grant: string) {
  const headers = { "x-drop-grant": grant }
  let output = ""
  const failed = (message: string) => show("failed", message, output.trim())
  try {
    const [config, archive] = await Promise.all([
      fetch(`${SERVER_APP_BASE}server.json`, { headers }),
      fetch(`/${APP_ARCHIVE_PATH}`, { headers }),
    ])
    if (config.status === 404 || archive.status === 404) return show("refused", "Open this app from Drop to run it.")
    if (!config.ok || !archive.ok) throw new Error(`Drop answered ${config.ok ? archive.status : config.status}.`)
    const server: AppServer = await config.json()
    const container = await bootWebContainer({
      files: await unpackArchive(archive),
      // The runner page sends this policy in every engine; declaring it spares Vivari a probe of the page.
      runtime: vivari({ base: SERVER_APP_BASE, documentIsolationPolicy: "isolate-and-require-corp" }),
      coep: "require-corp",
    })
    // The server sees each request as one to 127.0.0.1, so an app that builds absolute links needs its real address.
    const env = { DROP_APP_URL: location.origin, ...server.env }
    const run = await container.run(server.command as [string, ...string[]], { preview: true, env })
    void run.output.pipeTo(
      new WritableStream({
        write: (chunk) => {
          output = (output + chunk).slice(-OUTPUT_LIMIT)
        },
      }),
    )
    const preview = await run.previewReady!
    frame.src = new URL(location.pathname.slice(1) + location.search + location.hash, preview.url).href
    frame.hidden = false
    status.hidden = true
    status.dataset.state = "running"
    const code = await run.exit
    failed(`The app's server stopped with exit code ${code}.`)
  } catch (error) {
    output ||= String(error)
    failed("The app's server didn't start.")
  }
}

const grant = sessionStorage.getItem(GRANT)
if (!grant) show("refused", "Open this app from Drop to run it.")
else if (matchMedia("(pointer: coarse)").matches && !sessionStorage.getItem(STARTED))
  show("idle", "This app runs its server in your browser, which takes a moment and some battery.")
else void start(grant)
