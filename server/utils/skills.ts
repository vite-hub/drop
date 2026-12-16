import { defineSkill, defineSkills, type Skill } from "vite-hub/skills"
import { skills as comarkSkills } from "comark-ui/skills"
import prEvidenceMd from "../../skills/pr-evidence/SKILL.md?raw"
import compressScreenshot from "../../skills/pr-evidence/scripts/compress-screenshot.py?raw"
import prEvidenceReview from "../../skills/pr-evidence/references/review.md?raw"

const localFiles = import.meta.glob<string>("../../skills/**", {
  query: "?raw",
  import: "default",
  eager: true,
})

const comarkUi = comarkSkills.find((skill) => skill.name === "comark-ui")!
const prEvidence = defineSkill({
  "SKILL.md": prEvidenceMd,
  "scripts/compress-screenshot.py": compressScreenshot,
  "references/review.md": prEvidenceReview,
  "references/annotations.md": comarkUi.files[0]!.text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n+/, "").replaceAll(
    "](references/",
    "](comark-ui/references/",
  ),
  ...Object.fromEntries(comarkUi.files.map(({ path, text }) => [`references/comark-ui/${path}`, text])),
})

const localSkills = defineSkills(
  Object.fromEntries(Object.entries(localFiles).filter(([path]) => !path.startsWith("../../skills/pr-evidence/"))),
)
const LOCAL_SKILLS = [...localSkills, prEvidence].sort((a, b) => a.name.localeCompare(b.name))

const COMARK_SKILLS = "https://comark-ui.onmax.me/.well-known/skills/"
const BUNDLED_SKILLS = comarkSkills
  .filter((entry) => !LOCAL_SKILLS.some((local) => local.name === entry.name))
  .map((entry) => defineSkill(Object.fromEntries(entry.files.map((file) => [file.path, file.text]))))

export const SKILLS: Skill[] = [...LOCAL_SKILLS, ...BUNDLED_SKILLS]

export const sourceOf = (skill: Skill) =>
  BUNDLED_SKILLS.includes(skill)
    ? `${COMARK_SKILLS}${skill.name}/SKILL.md`
    : `https://github.com/vite-hub/drop/blob/main/skills/${skill.name}/SKILL.md`

export const findSkill = (name: string) => SKILLS.find((item) => item.name === name)
