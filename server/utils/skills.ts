import { defineSkill, defineSkills, type Skill } from "vite-hub/skills"
import { skills as comarkSkills } from "comark-ui/skills"
import drop from "../../skills/before-after-evidence/references/drop.md?raw"
import compressScreenshot from "../../skills/before-after-evidence/scripts/compress-screenshot.py?raw"

export const EVIDENCE = "before-after-evidence"
export const LEGACY_EVIDENCE = "pr-evidence"

const localSkills = defineSkills(
  import.meta.glob<string>(["../../skills/**", "!../../skills/before-after-evidence/**"], {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)

const bundledSkills = comarkSkills.map(({ name, files }) => {
  const sources = Object.fromEntries(files.map((file) => [file.path, file.text]))
  if (name === EVIDENCE) {
    sources["references/drop.md"] = drop
    sources["scripts/compress-screenshot.py"] = compressScreenshot
  }
  return defineSkill(sources)
})

export const SKILLS: Skill[] = [...localSkills, ...bundledSkills]

export const sourceOf = (skill: Skill) =>
  bundledSkills.includes(skill)
    ? `https://comark-ui.onmax.me/.well-known/skills/${skill.name}/SKILL.md`
    : `https://github.com/vite-hub/drop/blob/main/skills/${skill.name}/SKILL.md`

export const findSkill = (name: string) => SKILLS.find((item) => item.name === name)
