import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, existsSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createAdb } from "../lib/adb.mjs"
import { captureScreen } from "../lib/capture.mjs"
import { createImage, crop, decodePng, encodePng, stack } from "../lib/png.mjs"

// A simulated phone: 60×300 px at density 320 (30 dp wide — small to keep the test fast), edge-to-edge, with
// a status bar (10 px), a fixed header (20), a list that scrolls (220), a bottom navigation (30) and the
// system navigation bar (20). The list holds four 100 px sections.
const W = 60
const H = 300
const STATUS = 10
const HEADER = 20
const LIST = 220
const NAV = 30
const SYSNAV = 20
const SECTIONS = 4
const SECTION_H = 100
const LABELS = ["Início", "Categorias", "Carrinho", "Conta"]

function fill(image, x, y, w, h, rgb) {
    for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) image.data.set([...rgb, 255], (yy * image.width + xx) * 4)
}
function content() {
    const image = createImage(W, SECTIONS * SECTION_H)
    let s = 3
    for (let y = 0; y < image.height; y++) {
        if (y % SECTION_H < 6) continue // white gap at the top of each section
        s = (s * 1103515245 + 12345) & 0x7fffffff
        for (let x = 0; x < W; x++) image.data.set([(s >> (x % 7)) & 0xff, (y * 3) & 0xff, (x * 9) & 0xff, 255], (y * W + x) * 4)
    }
    return image
}
const header = () => {
    const im = createImage(W, HEADER, [200, 30, 40, 255])
    fill(im, 4, 6, 20, 8, [255, 255, 255])
    return im
}
const bottomNav = () => {
    const im = createImage(W, NAV, [255, 255, 255, 255])
    for (let i = 0; i < 4; i++) fill(im, i * 15 + 4, 6, 7, 7, i === 0 ? [200, 30, 40] : [80, 80, 80])
    return im
}

function fakePhone() {
    const page = content()
    let scroll = 0
    const max = page.height - LIST
    const screen = () =>
        stack([createImage(W, STATUS, [0, 0, 0, 255]), header(), crop(page, 0, scroll, W, LIST), bottomNav(), createImage(W, SYSNAV, [0, 0, 0, 255])])
    const node = (attrs, children = "") => `<node ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(" ")}>${children}</node>`
    const b = (x1, y1, x2, y2) => `[${x1},${y1}][${x2},${y2}]`
    const base = { package: "br.com.exemplo", clickable: "false", scrollable: "false", selected: "false", text: "", "content-desc": "", "resource-id": "" }
    const dump = () => {
        const top = STATUS + HEADER
        const rows = []
        for (let k = 0; k < SECTIONS; k++) {
            const y1 = top + k * SECTION_H - scroll
            const y2 = y1 + SECTION_H
            const v1 = Math.max(top, y1)
            const v2 = Math.min(top + LIST, y2)
            if (v2 <= v1) continue
            // uiautomator clips bounds to what is visible, and leaves out what is not.
            const t1 = Math.max(top, y1)
            const t2 = Math.min(top + LIST, y1 + 12)
            const title = t2 > t1 ? node({ ...base, class: "android.widget.TextView", text: `Section ${k + 1}`, "resource-id": "br.com.exemplo:id/section_title", bounds: b(0, t1, W, t2) }) : ""
            rows.push(node({ ...base, class: "android.widget.LinearLayout", "resource-id": "br.com.exemplo:id/section", bounds: b(0, v1, W, v2) }, title))
        }
        const navTop = top + LIST
        const items = LABELS.map((label, i) =>
            node({ ...base, class: "android.widget.FrameLayout", clickable: "true", selected: String(i === 0), bounds: b(i * 15, navTop, i * 15 + 15, navTop + NAV) }, node({ ...base, class: "android.widget.TextView", text: label, bounds: b(i * 15, navTop + 18, i * 15 + 15, navTop + NAV) })),
        ).join("")
        const tree = node(
            { ...base, class: "android.widget.FrameLayout", bounds: b(0, 0, W, H) },
            node({ ...base, class: "androidx.appcompat.widget.Toolbar", "resource-id": "br.com.exemplo:id/toolbar", bounds: b(0, STATUS, W, STATUS + HEADER) }) +
                node({ ...base, class: "androidx.recyclerview.widget.RecyclerView", scrollable: "true", "resource-id": "br.com.exemplo:id/home_list", bounds: b(0, top, W, top + LIST) }, rows.join("")) +
                node({ ...base, class: "android.widget.LinearLayout", "resource-id": "br.com.exemplo:id/nav", bounds: b(0, navTop, W, navTop + NAV) }, items),
        )
        return `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0">${tree}</hierarchy>`
    }
    const run = (args) => {
        const cmd = args.slice(1).join(" ")
        if (args[0] === "exec-out" && /screencap/.test(cmd)) return Buffer.from(encodePng(screen()))
        if (args[0] !== "shell") throw new Error(`unexpected adb ${args.join(" ")}`)
        if (cmd === "wm size") return `Physical size: ${W}x${H}\n`
        if (cmd === "wm density") return "Physical density: 320\n"
        if (cmd === "dumpsys window") return `InsetsSource id=1 type=statusBars frame=[0,0][${W},${STATUS}] visible=true\nInsetsSource id=2 type=navigationBars frame=[0,${H - SYSNAV}][${W},${H}] visible=true\n`
        if (/^uiautomator dump/.test(cmd)) return dump()
        const swipe = /^input swipe (\d+) (\d+) (\d+) (\d+)/.exec(cmd)
        if (swipe) {
            scroll = Math.max(0, Math.min(max, scroll + (Number(swipe[2]) - Number(swipe[4]))))
            return ""
        }
        throw new Error(`unexpected shell ${cmd}`)
    }
    return { adb: createAdb({ run }), page }
}

test("a scrolled screen is captured whole: stitched page, views on the page, sections and the bottom navigation", async () => {
    const { adb, page } = fakePhone()
    const out = mkdtempSync(join(tmpdir(), "app-clone-capture-"))
    const summary = await captureScreen(adb, { name: "home", out, packageName: "br.com.exemplo", wait: async () => {}, interval: 0 })

    const stitched = decodePng(readFileSync(join(out, "home", "screenshots", "375-fullpage.png")))
    const expected = stack([header(), page, bottomNav()])
    assert.equal(stitched.height, expected.height, "status and system navigation bars are cropped; header + whole list + bottom nav remain")
    assert.deepEqual(Buffer.from(stitched.data), Buffer.from(expected.data))
    assert.equal(summary.dpWidth, 30)
    assert.equal(summary.stitched.fixedTop, 10)
    assert.equal(summary.stitched.fixedBottom, 15)

    const ui = JSON.parse(readFileSync(join(out, "home", "ui.json"), "utf8"))
    const titles = ui.nodes.filter((n) => n.id === "section_title").map((n) => [n.text, n.box.y])
    assert.deepEqual(titles, [1, 2, 3, 4].map((k) => [`Section ${k}`, HEADER + (k - 1) * SECTION_H]), "each section title once, at its page position")
    const title = ui.nodes.find((n) => n.text === "Section 1")
    assert.equal(title.dp.y, HEADER / 2)

    const content = summary.sections.filter((s) => s.texts.some((t) => t.startsWith("Section")))
    assert.equal(content.length, 4)
    assert.ok(existsSync(join(out, "home", "sections", "01.png")))

    assert.deepEqual(summary.bottomNav.tabs.map((t) => [t.label, t.kind, t.active]), [
        ["Início", "home", true],
        ["Categorias", "categories", false],
        ["Carrinho", "cart", false],
        ["Conta", "account", false],
    ])
    const bar = JSON.parse(readFileSync(join(out, "home", "bottom-nav", "bar.json"), "utf8"))
    assert.equal(bar.layout.selectedColor, "#C81E28")
    assert.equal(bar.layout.unselectedColor, "#505050")
    assert.equal(bar.layout.theme, "classic")
    const icon = decodePng(readFileSync(bar.tabs[0].icon))
    assert.deepEqual([icon.width, icon.height], [96, 96])
})
