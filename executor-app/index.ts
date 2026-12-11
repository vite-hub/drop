import { accountRouter, defineApp, dynamicSkills, toolAnnotations, withApprovals } from "apps"
import { mcpRouter } from "apps/mcp"
import { always } from "apps/operations/approval"
import { wellKnownSkills } from "apps/skills"
import { DROP_ORIGIN, provider, target } from "./provider.js"

// Drop's Agent Skills come from its public skill index, so agents read them as skill_<name> tools.
// v2 doesn't read an MCP server's skill:// resources; this is the same set Drop serves there.
const SKILLS_URL = `${DROP_ORIGIN}/.well-known/skills/index.json`

export default defineApp(
  {
    icons: [{ src: "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAzNiAzNiI+CiAgPHRpdGxlPkRyb3A8L3RpdGxlPgogIDxtZXRhZGF0YT50d2Vtb2ppOnBhbG0tZG93bi1oYW5kIHZpYSBJY29uaWZ5PC9tZXRhZGF0YT4KICA8cGF0aCBmaWxsPSIjZWY5NjQ1IiBkPSJNMTcuNTU0IDI0LjhhMiAyIDAgMCAxLTEuNzkxLTEuMTA2Yy0xLjE2Mi0yLjMyNC0zLjY1NS00Ljk3OC01LjQxMS02LjI5NGEyIDIgMCAxIDEgMi40MDEtMy4yYzIuMTA3IDEuNTgxIDUuMDY4IDQuNjY3IDYuNTg5IDcuNzA2YTIgMiAwIDAgMS0xLjc4OCAyLjg5NCIvPgogIDxwYXRoIGZpbGw9IiNmZmRjNWQiIGQ9Ik0xOC4wMDIgMjRhMiAyIDAgMCAxLTEuNzkxLTEuMTA2Yy0xLjE2Mi0yLjMyNC0zLjY1NS00Ljk3OC01LjQxMS02LjI5NGEyIDIgMCAxIDEgMi40MDEtMy4yYzIuMTA3IDEuNTgxIDUuMDY4IDQuNjY3IDYuNTg5IDcuNzA2QTIgMiAwIDAgMSAxOC4wMDIgMjQiLz4KICA8cGF0aCBmaWxsPSIjZWY5NjQ1IiBkPSJNMjMuNTU0IDI2LjhhMiAyIDAgMCAxLTEuNzE3LS45NzJjLTIuMTA5LTMuNTE1LTQuNDA0LTUuNzk5LTkuNDQ3LTkuNDAxYTIuMDAxIDIuMDAxIDAgMCAxIDIuMzI0LTMuMjU1YzUuNDg3IDMuOTE5IDguMTUgNi41OTMgMTAuNTUzIDEwLjU5OWEyIDIgMCAwIDEtMS43MTMgMy4wMjkiLz4KICA8cGF0aCBmaWxsPSIjZmZkYzVkIiBkPSJNMjQuMDAyIDI2YTIgMiAwIDAgMS0xLjcxNy0uOTcyYy0yLjEwOS0zLjUxNS00LjQwNC01Ljc5OS05LjQ0Ny05LjQwMWEyLjAwMSAyLjAwMSAwIDAgMSAyLjMyNC0zLjI1NWM1LjQ4NyAzLjkxOSA4LjE1IDYuNTkzIDEwLjU1MyAxMC41OTlBMiAyIDAgMCAxIDI0LjAwMiAyNiIvPgogIDxwYXRoIGZpbGw9IiNlZjk2NDUiIGQ9Ik0yOS41NTIgMjYuMjk5YTIgMiAwIDAgMS0xLjQxNC0uNTg2Yy0yLjc1OC0yLjc1Ny01Ljg3MS01LjMwMy0xMC43NDgtOC43ODdhMiAyIDAgMCAxIDIuMzI0LTMuMjU1YzUuMDY4IDMuNjIxIDguMzI5IDYuMjkgMTEuMjUyIDkuMjEzYTIgMiAwIDAgMS0xLjQxNCAzLjQxNSIvPgogIDxwYXRoIGZpbGw9IiNmZmRjNWQiIGQ9Ik0zMCAyNS41YTIgMiAwIDAgMS0xLjQxNC0uNTg2Yy0yLjc1OC0yLjc1Ny01Ljg3MS01LjMwMy0xMC43NDgtOC43ODdhMiAyIDAgMCAxIDIuMzI0LTMuMjU1YzUuMDY4IDMuNjIxIDguMzI5IDYuMjkgMTEuMjUyIDkuMjEzQTIgMiAwIDAgMSAzMCAyNS41Ii8+CiAgPHBhdGggZmlsbD0iI2VmOTY0NSIgZD0ibTEzLjczNCAyNS43NS0xLjE3NS0yLjA4YTIuMjUgMi4yNSAwIDAgMS0uMTgtMS44MzJMMCAxMC4xMzV2OS41MThsLjI3OC4wNjlhOS41NiA5LjU2IDAgMCAxIDUuMDI4IDMuMTU2bDUuMzI5IDYuNDczIDEuMDcxIDIuOTMxYy4xMDEuMzM3LjQzNS42MTcuODU4LjcwNCAxLjM1NC4yNDYgMi44MTktLjM5NCAzLjA4MS0xLjM2OC4zODQtMS45NTktLjY2NC00LjA1Ny0xLjkxMS01Ljg2OCIvPgogIDxwYXRoIGZpbGw9IiNmZmRjNWQiIGQ9Im0wIDcuOTMyIDUuMjE1IDIuMjM1YzEuMTgyLjUwNiAyLjQzOS44MTIgMy43MjIuOTAzbDkuNTE2LjY4YzEuNjc4LjEyIDMuMzA5LjYwNSA0Ljc4IDEuNDIybDUuMDI3IDIuNzkzYTExLjUgMTEuNSAwIDAgMCAzLjcwNSAxLjI5NWwyLjIyNi4zNzFhMi4xNjYgMi4xNjYgMCAwIDEtLjM1NiA0LjMwMmMtMi41MjcgMC01LjAyNS0uNTQxLTcuMzI1LTEuNTg3bC0yLjg3My0xLjMwNmExMS41MyAxMS41MyAwIDAgMC05LjMxNi0uMTAxIDIuMjQ3IDIuMjQ3IDAgMCAwLTEuMDY3IDMuMTg1bDEuMTgzIDIuMDdhOC40MyA4LjQzIDAgMCAxIC45NDYgNS44MzIgMS45NDUgMS45NDUgMCAwIDEtMi4zNzEgMS41MDdjLS4zMzEtLjA4MS0uNTgzLS4zNTUtLjY3Ny0uNjgybC0uODM1LTIuOTE5LTUuNTAxLTYuNjAyYTkuNTYgOS41NiAwIDAgMC01LjAyOC0zLjE1NkwwIDE3LjkzMnoiLz4KICA8cGF0aCBmaWxsPSIjZWY5NjQ1IiBkPSJNMzMuODM0IDIxLjkzMmMtMi41MjcgMC01LjAyNS0uNTQxLTcuMzI1LTEuNTg3bC0yLjg3My0xLjMwNmExMS41MyAxMS41MyAwIDAgMC05LjMxNi0uMTAxIDIuMjUgMi4yNSAwIDAgMC0xLjA2OS45NjNsLjAwNi0uMDAzYTExLjUzIDExLjUzIDAgMCAxIDkuMzE2LjEwMWwyLjg3NCAxLjMwNmExNy43IDE3LjcgMCAwIDAgNy4zMjUgMS41ODdjLjgxNiAwIDEuNTE5LS40NTcgMS44ODgtMS4xMjRhMi4yIDIuMiAwIDAgMS0uODI2LjE2NCIvPgo8L3N2Zz4K", mimeType: "image/svg+xml" }],
    user: { accounts: { service: provider.many() } },
  },
  async ({ user, signal, cache, fetch }) => ({
    tools: await accountRouter(
      user?.accounts.service ?? [],
      async (account) => {
        const request = target(account)
        return withApprovals(
          await mcpRouter({ url: request.url, account, cache, headers: request.headers, signal }),
          (tool) => (toolAnnotations(tool)?.destructiveHint === true ? always() : undefined),
        )
      },
      { signal },
    ),
    dynamicSkills: dynamicSkills({
      list: () => wellKnownSkills({ url: SKILLS_URL, fetch, signal, cache }),
    }),
  }),
)
