// The app's native bottom navigation → what create-app's bottom bar takes: the same bar.json bottom-bar.mjs
// writes for a site (measurements, tabs with kind and active state, the derived Eitri layout) and each tab's
// icon as a 96×96 transparent PNG, one flat black. When the APK holds the tab icons as vectors, link.mjs
// points at them: the crop is the fallback.
import { deriveLayout, tabKind } from "../../../create-app/scripts/lib/bottomBar.mjs"
import { cornerRadius, sampleBox } from "./color.mjs"
import { createImage, crop, pixel, resize } from "./png.mjs"

export const ICON_SIDE = 96
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const rgb = (hex) => (hex ? [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) : [255, 255, 255])

/**
 * @param nav       screenStructure(...).bottomNav (px boxes on the frame)
 * @param frame     the screenshot the boxes refer to
 * @param nodes     the frame's nodes (labels)
 * @param scale     160 / density (px → dp)
 * @param screen    { width, height } in px (the full screen, for the gaps around a floating bar)
 */
export function barFromNav(nav, frame, { nodes = [], scale = 1, screen, navigationBar = null } = {}) {
    const dp = (v) => Math.round(v * scale * 10) / 10
    const box = nav.box
    const barSample = sampleBox(frame, box)
    const background = barSample.background
    const items = nav.items.map((item) => {
        const label = nodes.find((n) => n.text && n.text === item.label && inside(n.box, item.box))
        const iconBox = label ? { x: item.box.x, y: item.box.y, w: item.box.w, h: Math.max(4, label.box.y - item.box.y) } : item.box
        const ink = inkBox(frame, iconBox, rgb(background))
        const sample = ink ? sampleBox(frame, ink) : { foreground: null }
        const itemBg = sampleBox(frame, item.box).background
        return {
            index: item.index,
            label: item.label,
            href: null,
            active: item.selected,
            color: inkColor(frame, ink ?? iconBox, rgb(background)) ?? sample.foreground,
            background: itemBg !== background ? itemBg : undefined,
            iconSize: ink ? Math.round(Math.max(ink.w, ink.h) * scale) : null,
            ink,
        }
    })
    const screenWidth = screen?.width ?? frame.width
    const bottomLimit = navigationBar ? navigationBar.y : screen?.height ?? frame.height
    const bar = {
        background,
        items,
        labels: items.some((i) => i.label),
        height: dp(box.h),
        left: dp(box.x),
        right: dp(screenWidth - box.x - box.w),
        bottom: dp(Math.max(0, bottomLimit - box.y - box.h)),
        radius: cornerRadius(frame, box) !== null ? dp(cornerRadius(frame, box)) : 0,
        viewportWidth: dp(screenWidth),
    }
    const { layout, warnings } = deriveLayout(bar)
    const tabs = items.map((item) => ({ index: item.index, label: item.label, kind: tabKind(item) ?? `tab${item.index + 1}`, active: item.active }))
    return { bar, tabs, layout, warnings }
}

const inside = (a, b) => a && b && a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1

/** The bounding box of the pixels that differ from the background inside a box. */
export function inkBox(image, box, background) {
    let x1 = Infinity
    let y1 = Infinity
    let x2 = -1
    let y2 = -1
    for (let y = box.y; y < box.y + box.h; y++)
        for (let x = box.x; x < box.x + box.w; x++) {
            if (distance(pixel(image, x, y), background) > 60) {
                if (x < x1) x1 = x
                if (y < y1) y1 = y
                if (x > x2) x2 = x
                if (y > y2) y2 = y
            }
        }
    return x2 < 0 ? null : { x: x1, y: y1, w: x2 - x1 + 1, h: y2 - y1 + 1 }
}

function inkColor(image, box, background) {
    let best = null
    let bestDistance = 0
    for (let y = box.y; y < box.y + box.h; y += 1)
        for (let x = box.x; x < box.x + box.w; x += 1) {
            const p = pixel(image, x, y)
            const d = distance(p, background)
            if (d > bestDistance) {
                bestDistance = d
                best = p
            }
        }
    return best && bestDistance > 60 ? `#${best.slice(0, 3).map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase() : null
}

/** A tab icon as the bar takes it: square, centered, 96×96, black with the ink's strength as alpha. */
export function iconPng(image, ink, background, side = ICON_SIDE) {
    const pad = Math.round(Math.max(ink.w, ink.h) * 0.08)
    const edge = Math.max(ink.w, ink.h) + pad * 2
    const square = createImage(edge, edge, [0, 0, 0, 0])
    const src = crop(image, ink.x, ink.y, ink.w, ink.h)
    const bg = background
    const ox = Math.floor((edge - ink.w) / 2)
    const oy = Math.floor((edge - ink.h) / 2)
    for (let y = 0; y < src.height; y++)
        for (let x = 0; x < src.width; x++) {
            const p = (y * src.width + x) * 4
            const d = distance([src.data[p], src.data[p + 1], src.data[p + 2]], bg)
            const alpha = Math.max(0, Math.min(255, Math.round((d / 180) * 255)))
            const q = ((oy + y) * edge + ox + x) * 4
            square.data[q + 3] = alpha
        }
    return resize(square, side, side)
}
