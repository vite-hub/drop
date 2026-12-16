import type { PresencePerson } from "~/composables/usePresence"

export function presenceWhere(person: PresencePerson, site: boolean) {
  if (person.agent)
    return [person.agent.via && "via " + person.agent.via, person.agent.owner].filter(Boolean).join(" · ")
  if (!site) return ""
  if (!person.at) return "In Drop"
  const url = URL.parse(person.at)
  return url ? url.pathname + url.search : person.at
}

export function presenceStatus(person: PresencePerson) {
  if (!person.typing) return person.agent ? "Watching" : ""
  const action = person.agent ? "Working" : "Typing"
  return "thread" in person.typing ? action + " on #" + person.typing.thread : action
}

export const presenceLabel = (person: PresencePerson, site: boolean) =>
  [person.name, presenceWhere(person, site), presenceStatus(person)].filter(Boolean).join(" · ")
