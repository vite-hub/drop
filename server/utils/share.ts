import { type H3Event, HTTPError } from "vite-hub/server"
import { useServerEnv } from "vite-hub/env"
import { defaultShare, type DropMode, liveShare, type Share, shareBlock } from "#shared/share"
import type { DropKind } from "#shared/types"
import type { DropRow } from "./drops/types"
import { teamOf, teamsEnabled } from "./teams"

export function sharePolicy(event?: H3Event): { mode: DropMode; publicLinks: boolean } {
  const { mode, publicLinks, publicLinkDays } = useServerEnv(event).drop
  const days = publicLinkDays.trim()
  return { mode: mode === "team" ? "team" : "personal", publicLinks: publicLinks && !(days && Number(days) === 0) }
}

export function modeFor(
  node: Pick<DropRow, "teamFolder" | "teamId" | "ancestors"> | null | undefined,
  event?: H3Event,
) {
  const { mode } = sharePolicy(event)
  return mode === "team" || (node && teamOf(node)) ? ("team" as const) : ("personal" as const)
}

export const shareNow = (row: { share: Share }, mode: DropMode = sharePolicy().mode) => liveShare(row.share, mode)

export function shareFor(
  requested: Share | undefined,
  drop: { kind: DropKind; teamFolder?: boolean; team?: boolean; nested?: boolean },
  event?: H3Event,
): Share {
  const policy = sharePolicy(event)
  const mode: DropMode = policy.mode === "team" || drop.team ? "team" : "personal"
  const share = requested ?? (drop.teamFolder ? "team" : defaultShare(mode, policy.publicLinks, drop.nested))
  const blocked = shareBlock(share, mode, policy.publicLinks, drop, teamsEnabled(event))
  if (blocked) throw new HTTPError({ status: 400, statusText: `${blocked}${nextStep(share, mode)}` })
  return share
}

function nextStep(share: Share, mode: DropMode) {
  if (share === "team_edit" && mode === "team") return " Share it with the team instead."
  return share === "team" || share === "team_edit" ? " Keep it private, or share it with a public link." : ""
}
