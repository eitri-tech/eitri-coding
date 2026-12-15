// What pixels can tell about a view when no source says it: its background, its text color, the height of its
// ink (an estimate of the font size) and its corner radius. Used for every stack as the measured side of the
// comparison, and as the only measurement for Flutter and other stacks whose UI is not in readable files.
import { crop, pixel } from "./png.mjs"

export const hex = ([r, g, b]) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase()
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const key = (rgb) => ((rgb[0] >> 2) << 12) | ((rgb[1] >> 2) << 6) | (rgb[2] >> 2)

function dominant(colors) {
    const counts = new Map()
    for (const c of colors) {
        const k = key(c)
        const entry = counts.get(k)
        if (entry) entry.n++
        else counts.set(k, { n: 1, c })
    }
    return [...counts.values()].sort((a, b) => b.n - a.n)[0]?.c ?? null
}

/**
 * @param image  RGBA page or frame
 * @param box    px box on that image
 * @returns {{ background, foreground, inkHeight, radius }} hex colors, ink height and radius in px (null when unknown)
 */
export function sampleBox(image, box) {
    if (!box || box.w < 2 || box.h < 2) return { background: null, foreground: null, inkHeight: null, radius: null }
    const region = crop(image, box.x, box.y, box.w, box.h)
    const { width, height } = region
    // Background: the most common color inside the box, a pixel in from its edges (the edge may be a border).
    const inset = Math.min(2, Math.floor(Math.min(width, height) / 4))
    const ring = []
    for (let x = inset; x < width - inset; x++) ring.push(pixel(region, x, inset), pixel(region, x, height - 1 - inset))
    for (let y = inset; y < height - inset; y++) ring.push(pixel(region, inset, y), pixel(region, width - 1 - inset, y))
    const all = []
    for (let p = 0; p < region.data.length; p += 4) all.push([region.data[p], region.data[p + 1], region.data[p + 2]])
    const background = dominant(ring) ?? dominant(all)
    // Foreground: the most common color clearly different from the background (text, icon strokes).
    const ink = all.filter((c) => distance(c, background) > 90)
    const foreground = ink.length >= 4 ? dominant(ink) : null
    // Ink height: rows holding ink, first to last.
    let first = -1
    let last = -1
    if (foreground) {
        for (let y = 0; y < height; y++) {
            let has = false
            for (let x = 0; x < width && !has; x++) has = distance(pixel(region, x, y), background) > 90
            if (has) {
                if (first < 0) first = y
                last = y
            }
        }
    }
    return {
        background: background && hex(background),
        foreground: foreground && hex(foreground),
        inkHeight: first >= 0 ? last - first + 1 : null,
        radius: cornerRadius(image, box),
    }
}

/**
 * Corner radius of a box drawn on a different backdrop: how far along the top edge, from the left corner,
 * the box's own color starts. null when the box blends into what is around it.
 */
export function cornerRadius(image, box) {
    const inner = pixel(image, Math.round(box.x + box.w / 2), Math.round(box.y + Math.min(4, box.h / 2)))
    const outside = pixel(image, box.x - 2, box.y - 2)
    if (distance(inner, outside) < 30) return null
    const row = box.y
    let x = box.x
    while (x < box.x + box.w / 2 && distance(pixel(image, x, row), inner) > distance(pixel(image, x, row), outside)) x++
    return x - box.x
}

/**
 * A rough font size from the ink height of a one-line text: cap height + descenders ≈ 0.9–1.0 em, x-height ≈ 0.5 em.
 * Only a hint (`approx`): sources give the real value on every stack that has them.
 */
export function fontSizeFromInk(inkHeightDp, text = "") {
    if (!inkHeightDp) return null
    const hasDescender = /[gjpqy,]/.test(text)
    const hasCap = /[A-Z0-9ÁÉÍÓÚÂÊÔÃÕÇ]|[bdfhklt]/.test(text)
    const ratio = hasCap ? (hasDescender ? 0.95 : 0.72) : hasDescender ? 0.72 : 0.52
    return Math.round(inkHeightDp / ratio)
}
