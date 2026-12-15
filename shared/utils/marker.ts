import { markerColors, markerTips } from "vite-hub/comments/anchor"

export const MARK_TIPS = {
  marker: { ...markerTips.marker, icon: "i-mingcute-mark-pen-line", sizes: [8, 14, 22, 32] },
  pen: { ...markerTips.pen, icon: "i-mingcute-pen-2-line", sizes: [2, 3, 5, 8] },
  arrow: { ...markerTips.arrow, icon: "i-mingcute-arrow-right-up-line", sizes: [2, 3, 5, 8] },
  text: { ...markerTips.text, icon: "i-mingcute-text-line", sizes: [16, 20, 28, 36] },
} as const
export type MarkTip = keyof typeof MARK_TIPS

export const MARK_COLORS = markerColors
export type MarkColor = keyof typeof MARK_COLORS

export type MarkPen = { tip: MarkTip; color: MarkColor; sizes: Record<MarkTip, number> }
