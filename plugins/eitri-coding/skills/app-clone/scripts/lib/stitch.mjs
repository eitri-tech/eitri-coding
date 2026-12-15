// Stitches the screenshots of a scrolled screen into one full-page image, like a browser's full-page shot.
// A native app has no "full page": the capture swipes, screenshots, swipes again. Rows that never move
// across the frames are the fixed chrome (top bar on top, bottom bar / sticky buy button below); between
// them, each frame's content is the previous one shifted up by d rows, found by matching row hashes.
// Pure: frames in (same size, already cropped to the app's area), image and per-frame offsets out.
import { createImage } from "./png.mjs"

function rowHashes(image) {
    const { width, height, data } = image
    const hashes = new Array(height)
    const uniform = new Array(height)
    for (let y = 0; y < height; y++) {
        let h = 0x811c9dc5
        let same = true
        const base = y * width * 4
        for (let x = 0; x < width * 4; x++) {
            // Ignore the 2 low bits: anti-aliasing / compression noise between frames.
            h = Math.imul(h ^ (data[base + x] >> 2), 0x01000193)
            if (same && x >= 4 && data[base + x] !== data[base + (x % 4)]) same = false
        }
        hashes[y] = h >>> 0
        uniform[y] = same
    }
    return { hashes, uniform }
}

/** Leading rows equal in every frame (from the top, or from the bottom with fromBottom). */
function fixedRows(rows, height, fromBottom) {
    if (rows.length < 2) return 0
    let n = 0
    const cap = Math.floor(height * 0.4)
    while (n < cap) {
        const y = fromBottom ? height - 1 - n : n
        if (!rows.every((r) => r.hashes[y] === rows[0].hashes[y])) break
        n++
    }
    return n
}

/** How far B's content moved up relative to A's, within rows [top, bottom). null: no overlap found. */
export function findShift(a, b, top, bottom, { minMatches = 8, minRatio = 0.85 } = {}) {
    const region = bottom - top
    const index = new Map()
    for (let y = top; y < bottom; y++) {
        if (a.uniform[y]) continue
        const list = index.get(a.hashes[y])
        if (list) list.push(y)
        else index.set(a.hashes[y], [y])
    }
    let informativeB = 0
    let unchanged = 0
    const votes = new Map()
    for (let y = top; y < bottom; y++) {
        if (a.hashes[y] === b.hashes[y]) unchanged++
        if (b.uniform[y]) continue
        informativeB++
        for (const ya of index.get(b.hashes[y]) ?? []) {
            const d = ya - y
            if (d > 0) votes.set(d, (votes.get(d) ?? 0) + 1)
        }
    }
    if (unchanged === region) return 0
    let best = null
    for (const [d, count] of votes) if (!best || count > best.count || (count === best.count && d < best.d)) best = { d, count }
    if (!best) return null
    // The overlap is rows [top, bottom - d) of B: enough of its informative rows must match.
    let informativeOverlap = 0
    let matched = 0
    for (let y = top; y < bottom - best.d; y++) {
        if (b.uniform[y]) continue
        informativeOverlap++
        if (a.hashes[y + best.d] === b.hashes[y]) matched++
    }
    if (matched < Math.min(minMatches, informativeOverlap) || matched / Math.max(1, informativeOverlap) < minRatio) return null
    return best.d
}

/**
 * @param frames  RGBA images of the same size, in scroll order
 * @returns {{ image, top, bottom, offsets: number[], shifts: (number|null)[], gaps: number[], ended: boolean, used: number }}
 *   offsets[i]: how far frame i's content sits below frame 0's (add it to a content y of frame i to get its page y)
 *   used: frames that contributed (a frame identical to the previous one ends the scroll)
 */
export function stitch(frames) {
    if (!frames.length) throw new Error("stitch: no frames")
    const { width, height } = frames[0]
    const rows = frames.map(rowHashes)
    const top = fixedRows(rows, height, false)
    const bottom = fixedRows(rows, height, true)
    const contentEnd = height - bottom
    const offsets = [0]
    const shifts = []
    const gaps = []
    const pieces = [{ frame: 0, from: 0, to: contentEnd }]
    let ended = false
    let used = 1
    for (let i = 1; i < frames.length; i++) {
        const d = findShift(rows[i - 1], rows[i], top, contentEnd)
        shifts.push(d)
        if (d === 0) {
            ended = true
            break
        }
        used++
        if (d === null) {
            // No overlap (a swipe longer than the screen, an animation): append the whole content, flagged.
            gaps.push(i)
            offsets.push(offsets[i - 1] + (contentEnd - top))
            pieces.push({ frame: i, from: top, to: contentEnd })
        } else {
            offsets.push(offsets[i - 1] + d)
            pieces.push({ frame: i, from: contentEnd - d, to: contentEnd })
        }
    }
    const contentHeight = pieces.reduce((sum, p) => sum + (p.to - p.from), 0)
    const image = createImage(width, contentHeight + bottom)
    let y = 0
    for (const p of pieces) {
        const src = frames[p.frame].data
        image.data.set(src.subarray(p.from * width * 4, p.to * width * 4), y * width * 4)
        y += p.to - p.from
    }
    const last = frames[used - 1]
    image.data.set(last.data.subarray(contentEnd * width * 4, height * width * 4), y * width * 4)
    return { image, top, bottom, offsets, shifts, gaps, ended, used }
}

/** Where a y measured on frame i lands on the stitched page. */
export function pageY(y, i, { top, bottom, offsets, frameHeight, pageHeight }) {
    if (y < top) return i === 0 ? y : null // the fixed top bar exists once, at the top
    if (y >= frameHeight - bottom) return pageHeight - (frameHeight - y)
    return y + offsets[i]
}
