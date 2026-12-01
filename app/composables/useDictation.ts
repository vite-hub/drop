interface Recognizer extends EventTarget {
  lang: string
  continuous: boolean
  interimResults: boolean
  start(): void
  stop(): void
  abort(): void
  addEventListener(type: "result", listener: (event: SpeechRecognitionEvent) => void): void
  addEventListener(type: "error", listener: (event: SpeechRecognitionErrorEvent) => void): void
  addEventListener(type: "end", listener: () => void): void
}
type RecognizerClass = new () => Recognizer

declare global {
  interface Window {
    SpeechRecognition?: RecognizerClass
    webkitSpeechRecognition?: RecognizerClass
  }
}

const recognizerClass = () => window.SpeechRecognition ?? window.webkitSpeechRecognition

const PROBLEMS: Record<string, string> = {
  "not-allowed": "The microphone is blocked. Allow it for this site, or use your keyboard's microphone.",
  "service-not-allowed": "Dictation isn't available here. Use your keyboard's microphone.",
  "audio-capture": "No microphone found. Use your keyboard's microphone.",
  network: "Dictation needs a connection. Try again, or use your keyboard's microphone.",
}

export function spokenText(results: ArrayLike<ArrayLike<{ transcript: string }>>) {
  let text = ""
  for (const result of Array.from(results)) {
    const said = result[0]?.transcript.trim()
    if (!said) continue
    if (!text || said.toLowerCase().startsWith(text.toLowerCase())) text = said
    else text = `${text} ${said}`
  }
  return text
}

export function useDictation() {
  const listening = ref(false)
  const problem = ref<string>()
  const supported = useSupported(() => Boolean(recognizerClass()))
  let current: Recognizer | undefined

  function start(write: (spoken: string) => void) {
    const Recognizer = recognizerClass()
    if (!Recognizer) return false
    current?.abort()
    const engine = new Recognizer()
    current = engine
    engine.lang = navigator.language
    engine.continuous = true
    engine.interimResults = true
    engine.addEventListener("result", (event) => write(spokenText(event.results)))
    engine.addEventListener("error", (event) => {
      if (current === engine) problem.value = PROBLEMS[event.error]
    })
    engine.addEventListener("end", () => {
      if (current !== engine) return
      current = undefined
      listening.value = false
    })
    problem.value = undefined
    listening.value = true
    try {
      engine.start()
    } catch {
      current = undefined
      listening.value = false
      return false
    }
    return true
  }

  function stop() {
    current?.stop()
    listening.value = false
  }

  onScopeDispose(() => {
    current?.abort()
    current = undefined
  })

  return { supported, listening, problem, start, stop }
}
