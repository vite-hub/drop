import { defineSkill, defineSkills, type Skill } from "vite-hub/skills"
import { EVIDENCE } from "./skill-names"

const localSkillLoaders = import.meta.glob<string>(["../../skills/**", "!../../skills/before-after-evidence/**"], {
  query: "?raw",
  import: "default",
  eager: false,
})

const bundled = new WeakSet<Skill>()
let loaded: Promise<readonly Skill[]> | undefined

export function loadSkills(): Promise<readonly Skill[]> {
  return (loaded ??= (async () => {
    const [localEntries, { skills: comarkSkills }, { default: drop }, { default: compressScreenshot }] =
      await Promise.all([
        Promise.all(Object.entries(localSkillLoaders).map(async ([path, load]) => [path, await load()] as const)),
        import("comark-ui/skills"),
        import("../../skills/before-after-evidence/references/drop.md?raw"),
        import("../../skills/before-after-evidence/scripts/compress-screenshot.py?raw"),
      ])
    const localSkills = defineSkills(Object.fromEntries(localEntries))
    const bundledSkills = comarkSkills.map(({ name, files }) => {
      const sources = Object.fromEntries(files.map((file) => [file.path, file.text]))
      if (name === EVIDENCE) {
        sources["references/drop.md"] = drop
        sources["scripts/compress-screenshot.py"] = compressScreenshot
      }
      const skill = defineSkill(sources)
      bundled.add(skill)
      return skill
    })
    return [...localSkills, ...bundledSkills]
  })().catch((error) => {
    loaded = undefined
    throw error
  }))
}

export const sourceOf = (skill: Skill) =>
  bundled.has(skill)
    ? `https://comark-ui.onmax.me/.well-known/skills/${skill.name}/SKILL.md`
    : `https://github.com/vite-hub/drop/blob/main/skills/${skill.name}/SKILL.md`

export const findSkill = async (name: string) => (await loadSkills()).find((item) => item.name === name)
