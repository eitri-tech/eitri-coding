import { test } from "node:test"
import assert from "node:assert/strict"
import { createImage, crop, decodePng, encodePng, stack } from "../lib/png.mjs"
import { pageY, stitch } from "../lib/stitch.mjs"

// A tall "page": every row a distinct color pattern, with stretches of plain white like real pages have.
function page(width, height, seed = 1) {
    const image = createImage(width, height)
    let s = seed
    for (let y = 0; y < height; y++) {
        if (y % 97 < 20) continue // white gaps between "sections"
        s = (s * 1103515245 + 12345) & 0x7fffffff
        for (let x = 0; x < width; x++) {
            const p = (y * width + x) * 4
            image.data[p] = (s >> (x % 8)) & 0xff
            image.data[p + 1] = (y * 7 + x) & 0xff
            image.data[p + 2] = (s >> 3) & 0xff
        }
    }
    return image
}
const solid = (width, height, rgb) => createImage(width, height, [...rgb, 255])

/** What the phone shows after scrolling the page to `scroll`: fixed header + a window of the content + fixed footer. */
function frame(content, scroll, { header, footer, viewport }) {
    const windowHeight = viewport - header.height - footer.height
    return stack([header, crop(content, 0, Math.min(scroll, content.height - windowHeight), content.width, windowHeight), footer])
}

test("png round trip keeps every pixel", () => {
    const image = page(13, 9)
    const back = decodePng(encodePng(image))
    assert.equal(back.width, 13)
    assert.deepEqual(Buffer.from(back.data), Buffer.from(image.data))
})

test("stitching swiped frames rebuilds the page between a fixed top bar and a fixed bottom bar", () => {
    const width = 24
    const content = page(width, 900)
    const header = page(width, 30, 99)
    const footer = solid(width, 25, [10, 20, 200])
    const opts = { header, footer, viewport: 300 }
    const windowHeight = 300 - 30 - 25
    const scrolls = [0, 160, 320, 480, content.height - windowHeight, content.height - windowHeight]
    const frames = scrolls.map((s) => frame(content, s, opts))
    const result = stitch(frames)
    assert.equal(result.top, 30)
    assert.equal(result.bottom, 25)
    assert.equal(result.ended, true, "the repeated last frame ends the scroll")
    assert.deepEqual(result.offsets, [0, 160, 320, 480, content.height - windowHeight])
    assert.equal(result.image.height, 30 + content.height + 25)
    const expected = stack([header, content, footer])
    assert.deepEqual(Buffer.from(result.image.data), Buffer.from(expected.data))
    // A node 10 rows into the content of frame 2 sits at 30 + 320 + 10 on the page.
    const geometry = { ...result, frameHeight: 300, pageHeight: result.image.height }
    assert.equal(pageY(40, 2, geometry), 360)
    assert.equal(pageY(5, 2, geometry), null, "the top bar is kept once, from the first frame")
    assert.equal(pageY(290, 3, geometry), result.image.height - 10)
})

test("a frame with no overlap is appended whole and reported as a gap", () => {
    const width = 16
    const content = page(width, 1200, 7)
    const header = page(width, 20, 5)
    const footer = solid(width, 20, [0, 0, 0])
    const opts = { header, footer, viewport: 200 }
    const frames = [0, 100, 600].map((s) => frame(content, s, opts))
    const result = stitch(frames)
    assert.deepEqual(result.gaps, [2])
    assert.equal(result.offsets[1], 100)
})
