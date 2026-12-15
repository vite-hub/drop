import { defineSkill, defineSkills, type Skill } from "vite-hub/skills"
import comarkUiSkill from "comark-ui/skills/comark-ui/SKILL.md?raw"
import prEvidenceMd from "../../skills/pr-evidence/SKILL.md?raw"
import compressScreenshot from "../../skills/pr-evidence/scripts/compress-screenshot.py?raw"
import prEvidenceReview from "../../skills/pr-evidence/references/review.md?raw"

const localFiles = import.meta.glob<string>("../../skills/**", {
  query: "?raw",
  import: "default",
  eager: true,
})

const comarkFiles = import.meta.glob<string>("./**", {
  base: "../../node_modules/comark-ui/dist/skills",
  query: "?raw",
  import: "default",
  eager: true,
})

const prEvidence = defineSkill({
  "SKILL.md": prEvidenceMd,
  "scripts/compress-screenshot.py": compressScreenshot,
  "references/review.md": prEvidenceReview,
  "references/annotations.md": comarkUiSkill
    .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n+/, "")
    .replaceAll("](references/", "](comark-ui/references/"),
  ...Object.fromEntries(
    Object.entries(comarkFiles)
      .filter(([path]) => path.startsWith("./comark-ui/"))
      .map(([path, text]) => [`references/${path.slice(2)}`, text]),
  ),
})

const localSkills = defineSkills(
  Object.fromEntries(Object.entries(localFiles).filter(([path]) => !path.startsWith("../../skills/pr-evidence/"))),
)
const LOCAL_SKILLS = [...localSkills, prEvidence].sort((a, b) => a.name.localeCompare(b.name))

const COMARK_SKILLS = "https://comark-ui.onmax.me/.well-known/skills/"
const BUNDLED_SKILLS = defineSkills(comarkFiles).filter(
  (entry) => !LOCAL_SKILLS.some((local) => local.name === entry.name),
)

export const SKILLS: Skill[] = [...LOCAL_SKILLS, ...BUNDLED_SKILLS]

export const sourceOf = (skill: Skill) =>
  BUNDLED_SKILLS.includes(skill)
    ? `${COMARK_SKILLS}${skill.name}/SKILL.md`
    : `https://github.com/vite-hub/drop/blob/main/skills/${skill.name}/SKILL.md`

export const findSkill = (name: string) => SKILLS.find((item) => item.name === name)
