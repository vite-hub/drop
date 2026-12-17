import { bootWebContainer, unpackArchive } from "vite-hub/web-container"
import { vivari } from "@vite-hub/web-container/vivari"
import { serverAppRuntime } from "../../shared/plan-runtime"
import { SERVER_APP_BASE } from "../../shared/server-app"
import { APP_ARCHIVE_PATH, type AppServer } from "../../shared/types"
import { appUrl, relay } from "./relay"

const GRANT = "drop-grant"
const STARTED = "drop-started"
const OUTPUT_LIMIT = 20_000

const status = document.querySelector<HTMLElement>("#status")!
const frame = document.querySelector<HTMLIFrameElement>("#app")!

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

const framed = parent !== window

// The page the app shows first, until the viewer asks for another, and its address once the app's server answers.
let opening = location.pathname + location.search + location.hash
let preview: string | undefined
function open(path: string) {
  opening = path
  const url = preview && appUrl(path, preview)
  if (url) frame.src = url
}

/** Passes messages between the viewer at `viewer` and the app's frame, and opens the pages the viewer asks for. */
function listen(viewer: string) {
  addEventListener("message", (event) => {
    const relayed = relay(event, { viewer: parent, viewerOrigin: viewer, app: frame.contentWindow, appOrigin: origin })
    if (!relayed) return
    if ("open" in relayed) open(relayed.open)
    else if (relayed.to === "app") frame.contentWindow?.postMessage(relayed.message, origin)
    else parent.postMessage(relayed.message, viewer)
  })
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
    const server: AppServer & { viewer?: string } = await config.json()
    if (framed && server.viewer) listen(server.viewer)
    const container = await bootWebContainer({
      files: await unpackArchive(archive),
      runtime: vivari({ base: SERVER_APP_BASE, documentIsolationPolicy: "isolate-and-require-corp" }),
      coep: "require-corp",
      // Every runner of this origin shares it, and it does nothing outside the viewer, as in a tab of the app's own.
      previewScript: serverAppRuntime(),
    })
    const env = { DROP_APP_URL: location.origin, ...server.env }
    // SAFETY: publish requires at least one argument in a server's command.
    const run = await container.run(server.command as [string, ...string[]], { preview: true, env })
    void run.output.pipeTo(
      new WritableStream({
        write: (chunk) => {
          output = (output + chunk).slice(-OUTPUT_LIMIT)
        },
      }),
    )
    preview = (await run.previewReady!).url
    open(opening)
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
