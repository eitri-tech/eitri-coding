// One screen of the app, captured the way site-clone captures a page: the full scrolled screen as one image,
// its view tree in page coordinates (dp), its sections cut out, what each view's pixels say (colors, ink,
// radius), its bottom navigation, and flags (WebView, FLAG_SECURE). The device is driven through `adb`
// (lib/adb.mjs), so tests run it against a simulated phone.
import { mkdirSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { isBlank, parseInsets, parseWmDensity, parseWmSize } from "./adb.mjs"
import { barFromNav, iconPng, ICON_SIDE } from "./bar.mjs"
import { fontSizeFromInk, sampleBox } from "./color.mjs"
import { crop, decodePng, encodePng } from "./png.mjs"
import { screenStack } from "./stack.mjs"
import { pageY, stitch } from "./stitch.mjs"
import { parseUiDump, screenStructure } from "./uiTree.mjs"

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const hashOf = (buf) => {
    let h = 0x811c9dc5
    for (let i = 0; i < buf.length; i += 7) h = Math.imul(h ^ buf[i], 0x01000193)
    return h >>> 0
}

/** Screenshots until two in a row are the same (animations, loaders, images arriving), or the timeout. */
export async function settle(adb, { interval = 700, timeout = 12_000, wait = sleep } = {}) {
    let previous = null
    const start = Date.now()
    for (;;) {
        const png = adb.screencap()
        const h = hashOf(png)
        if (previous !== null && h === previous) return png
        if (Date.now() - start > timeout) return png
        previous = h
        await wait(interval)
    }
}

/**
 * @param adb     createAdb(...)
 * @param opts    { name, out, packageName, appStack, maxSwipes, scroll, wait, interval }
 * @returns the capture summary (also written to <out>/<name>/capture.json)
 */
export async function captureScreen(adb, { name, out, packageName, appStack = null, maxSwipes = 15, scroll = true, wait = sleep, interval = 700 } = {}) {
    const dir = join(out, name)
    rmSync(dir, { recursive: true, force: true })
    for (const sub of ["screenshots", "frames", "sections", "ui"]) mkdirSync(join(dir, sub), { recursive: true })
    const size = parseWmSize(adb.shell("wm size")).current
    const density = parseWmDensity(adb.shell("wm density")).current ?? 160
    const scale = 160 / density
    const insets = parseInsets(adb.shell("dumpsys window"))

    const frames = []
    const dumps = []
    let png = await settle(adb, { wait, interval })
    for (let k = 0; ; k++) {
        const xml = adb.uiDump()
        frames.push(decodePng(png))
        dumps.push(xml)
        writeFileSync(join(dir, "frames", `${String(k + 1).padStart(2, "0")}.png`), png)
        writeFileSync(join(dir, "ui", `${String(k + 1).padStart(2, "0")}.xml`), xml)
        if (!scroll || k >= maxSwipes) break
        const first = parseUiDump(dumps[0], { density })
        const structure = screenStructure(first.nodes, { packageName })
        const box = structure.scroll?.box ?? structure.appBox
        if (!box) break
        // A slow swipe over half the scrolling area: no fling, so consecutive frames overlap.
        const x = box.x + box.w / 2
        adb.swipe(x, box.y + box.h * 0.75, x, box.y + box.h * 0.25, 900)
        const next = await settle(adb, { wait, interval })
        if (hashOf(next) === hashOf(png)) break
        png = next
    }

    const parsed = dumps.map((xml) => parseUiDump(xml, { density }))
    const structure = screenStructure(parsed[0].nodes, { packageName, screen: { x: 0, y: 0, w: size?.width ?? frames[0].width, h: size?.height ?? frames[0].height } })
    // The app's content box: its area without the system bars drawn over it (edge-to-edge apps).
    const appBox = structure.appBox ?? { x: 0, y: 0, w: frames[0].width, h: frames[0].height }
    let top = appBox.y
    let bottom = appBox.y + appBox.h
    if (insets.statusBar && insets.statusBar.y + insets.statusBar.h > top) top = insets.statusBar.y + insets.statusBar.h
    if (insets.navigationBar && insets.navigationBar.y < bottom && insets.navigationBar.w >= appBox.w * 0.9) bottom = insets.navigationBar.y
    const content = { x: appBox.x, y: top, w: appBox.w, h: bottom - top }
    const secure = frames.every(isBlank) && parsed[0].nodes.length > 3
    const cropped = frames.map((f) => crop(f, content.x, content.y, content.w, content.h))
    const stitched = secure ? { image: cropped[0], top: 0, bottom: 0, offsets: [0], shifts: [], gaps: [], ended: true, used: 1 } : stitch(cropped)
    const page = stitched.image
    const geometry = { ...stitched, frameHeight: content.h, pageHeight: page.height }
    writeFileSync(join(dir, "screenshots", "375-fullpage.png"), encodePng(page))
    writeFileSync(join(dir, "screenshots", "viewport.png"), encodePng(cropped[0]))

    // Every view of every frame, placed on the page once. A list recycles its rows (paths change) and uiautomator
    // clips a view cut by the list's edge to its visible part: instances of the same view (same class, id, text,
    // column) whose page ranges overlap are one view, kept at its tallest (unclipped) size.
    const candidates = []
    const dp = (v) => Math.round(v * scale * 10) / 10
    for (let i = 0; i < stitched.used; i++) {
        for (const n of parsed[i].nodes) {
            if (n.package !== structure.package || !n.box || n.box.w <= 0 || n.box.h <= 0) continue
            const yIn = n.box.y - content.y
            if (yIn < 0 || yIn >= content.h) continue
            const y = pageY(yIn, i, geometry)
            if (y === null) continue
            candidates.push({ n, i, box: { x: n.box.x - content.x, y, w: n.box.w, h: Math.min(n.box.h, page.height - y) } })
        }
    }
    const groups = new Map()
    for (const c of candidates) {
        const key = `${c.n.class}|${c.n.id}|${c.n.text}|${c.n.desc}|${Math.round(c.box.x / 4)}|${Math.round(c.box.w / 4)}`
        const list = groups.get(key) ?? []
        const same = list.find((o) => c.box.y < o.box.y + o.box.h && o.box.y < c.box.y + c.box.h)
        if (!same) list.push(c)
        else if (c.box.h > same.box.h) Object.assign(same, c)
        groups.set(key, list)
    }
    const nodes = []
    for (const { n, i, box } of [...groups.values()].flat()) {
        const leaf = !n.children.length || n.text || n.desc || n.id
        const pixels = leaf ? sampleBox(page, box) : null
        nodes.push({
            frame: i + 1,
            path: n.path,
            class: n.class,
            type: n.type,
            ...(n.id ? { id: n.id } : {}),
            ...(n.text ? { text: n.text } : {}),
            ...(n.desc ? { desc: n.desc } : {}),
            ...(n.clickable ? { clickable: true } : {}),
            ...(n.scrollable ? { scrollable: true } : {}),
            ...(n.selected ? { selected: true } : {}),
            box,
            dp: { x: dp(box.x), y: dp(box.y), w: dp(box.w), h: dp(box.h) },
            ...(pixels
                ? {
                      pixels: {
                          background: pixels.background,
                          foreground: pixels.foreground,
                          ...(pixels.radius ? { radius: dp(pixels.radius) } : {}),
                          ...(n.text && pixels.inkHeight ? { inkHeight: dp(pixels.inkHeight), fontSizeApprox: fontSizeFromInk(dp(pixels.inkHeight), n.text) } : {}),
                      },
                  }
                : {}),
        })
    }
    nodes.sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)

    // Sections: the scrolling container's direct rows, by geometry on the page.
    const sections = sectionsOf(parsed, stitched, structure, content, geometry, page)
    sections.forEach((s, i) => {
        s.image = join("sections", `${String(i + 1).padStart(2, "0")}.png`)
        writeFileSync(join(dir, s.image), encodePng(crop(page, 0, s.box.y, page.width, s.box.h)))
        s.dp = { y: dp(s.box.y), h: dp(s.box.h) }
        s.texts = nodes.filter((n) => (n.text || n.desc) && n.box.y >= s.box.y && n.box.y < s.box.y + s.box.h).slice(0, 12).map((n) => n.text ?? n.desc)
        s.ids = [...new Set(nodes.filter((n) => n.id && n.box.y >= s.box.y && n.box.y < s.box.y + s.box.h).map((n) => n.id))].slice(0, 20)
    })

    let bottomNav = null
    if (structure.bottomNav && !secure) {
        const nav = structure.bottomNav
        const navFrame = frames[0]
        const result = barFromNav(nav, navFrame, { nodes: parsed[0].nodes, scale, screen: size ?? { width: navFrame.width, height: navFrame.height }, navigationBar: insets.navigationBar })
        const iconsDir = join(dir, "bottom-nav", "icons")
        mkdirSync(iconsDir, { recursive: true })
        const bg = result.bar.background ? [1, 3, 5].map((k) => parseInt(result.bar.background.slice(k, k + 2), 16)) : [255, 255, 255]
        result.tabs.forEach((tab, i) => {
            const ink = result.bar.items[i].ink
            if (!ink) return
            tab.icon = join(iconsDir, `${String(i + 1).padStart(2, "0")}-${tab.kind}.png`)
            writeFileSync(tab.icon, encodePng(iconPng(navFrame, ink, bg, ICON_SIDE)))
        })
        writeFileSync(join(dir, "bottom-nav", "store-bar.png"), encodePng(crop(navFrame, nav.box.x, nav.box.y, nav.box.w, nav.box.h)))
        bottomNav = { found: true, source: "app", native: nav.native, ...result, storeBar: join(dir, "bottom-nav", "store-bar.png") }
        writeFileSync(join(dir, "bottom-nav", "bar.json"), JSON.stringify(bottomNav, null, 2) + "\n")
    }

    const stack = screenStack(parsed[0].nodes, { webviewShare: structure.webview?.share ?? 0, appStack })
    const summary = {
        name,
        package: structure.package,
        density,
        scale,
        screen: size,
        dpWidth: dp(content.w),
        content,
        stack,
        secure,
        webview: structure.webview,
        frames: frames.length,
        stitched: { used: stitched.used, ended: stitched.ended, fixedTop: dp(stitched.top), fixedBottom: dp(stitched.bottom), gaps: stitched.gaps, pageHeight: dp(page.height) },
        topBar: structure.topBar,
        bottomNav: bottomNav && { tabs: bottomNav.tabs, layout: bottomNav.layout, warnings: bottomNav.warnings },
        sections: sections.map(({ index, box, dp: d, image, texts, ids }) => ({ index, dp: d, image, texts, ids })),
        warnings: [
            ...(secure ? ["FLAG_SECURE: the app blocks screenshots on this screen. Its tree (ui.json) is still read; the look comes from the sources or the site."] : []),
            ...(structure.webview ? [`A WebView covers ${Math.round(structure.webview.share * 100)}% of the app: this screen is web content — capture its URL with site-clone (webview_url in eitri-device) or the code's web assets.`] : []),
            ...(stitched.gaps.length ? [`Frames ${stitched.gaps.join(", ")} did not overlap the previous one: the page has a seam there (a carousel moved, or the swipe flung). Re-run with --interval 1200.`] : []),
            ...(!stitched.ended && scroll && frames.length > maxSwipes ? [`Stopped after ${maxSwipes} swipes before the end of the screen: raise --max-swipes.`] : []),
        ],
    }
    writeFileSync(join(dir, "ui.json"), JSON.stringify({ ...summary, nodes }, null, 2) + "\n")
    writeFileSync(join(dir, "capture.json"), JSON.stringify(summary, null, 2) + "\n")
    writeFileSync(join(dir, "README.md"), readme(summary, nodes))
    return summary
}

function sectionsOf(parsed, stitched, structure, content, geometry, page) {
    const scrollPath = structure.scroll?.path
    const rows = []
    for (let i = 0; i < stitched.used; i++) {
        const nodes = parsed[i].nodes
        const scroll = scrollPath ? nodes.find((n) => n.path === scrollPath) ?? nodes.find((n) => n.scrollable && n.class === structure.scroll.class) : null
        if (!scroll) continue
        for (const childPath of scroll.children) {
            const child = nodes.find((n) => n.path === childPath)
            if (!child?.box || child.box.h < 8) continue
            const yIn = child.box.y - content.y
            const y = pageY(Math.max(0, yIn), i, geometry)
            if (y === null) continue
            const visibleTop = Math.max(child.box.y, content.y)
            // The last row the child covers (bottom edges are exclusive: the row at the edge belongs to what follows).
            const last = pageY(Math.min(content.h - 1, child.box.y + child.box.h - content.y - 1), i, geometry)
            const top = yIn < 0 ? y - (visibleTop - child.box.y) : y
            rows.push({ y: Math.max(0, top), end: Math.min(page.height, last === null ? y + child.box.h : last + 1) })
        }
    }
    rows.sort((a, b) => a.y - b.y)
    const merged = []
    for (const r of rows) {
        const last = merged.at(-1)
        if (last && r.y < last.end - 4) last.end = Math.max(last.end, r.end)
        else merged.push({ ...r })
    }
    const fixedTop = stitched.top
    const out = []
    if (fixedTop > 8) out.push({ index: 0, kind: "top-bar", box: { y: 0, h: fixedTop } })
    for (const m of merged) if (m.end - m.y >= 8) out.push({ index: out.length, kind: "content", box: { y: m.y, h: m.end - m.y } })
    if (!merged.length) out.push({ index: out.length, kind: "content", box: { y: fixedTop, h: page.height - fixedTop - stitched.bottom } })
    if (stitched.bottom > 8) out.push({ index: out.length, kind: "bottom-fixed", box: { y: page.height - stitched.bottom, h: stitched.bottom } })
    return out
}

function readme(summary, nodes) {
    const lines = [
        `# App capture — ${summary.name}`,
        "",
        `Package \`${summary.package}\` · stack on this screen: **${summary.stack.stack}** (${summary.stack.evidence.join("; ")}) · density ${summary.density} → ${summary.dpWidth} dp wide · ${summary.frames} frames, page ${summary.stitched.pageHeight} dp tall.`,
        "",
        ...(summary.warnings.length ? ["## Warnings", "", ...summary.warnings.map((w) => `- ${w}`), ""] : []),
        "## Files",
        "",
        "| File | What |",
        "|---|---|",
        "| `screenshots/375-fullpage.png` | the whole screen, stitched (device px; compare tools scale it to 375) |",
        "| `screenshots/viewport.png` | what the phone shows first |",
        "| `sections/NN.png` | each row of the scrolling content, top to bottom (see below) |",
        "| `ui.json` | every view on the page: class, id, text, box (px) and `dp`, and what its pixels say (`pixels`: background, foreground, radius, ink height → fontSizeApprox) |",
        "| `frames/`, `ui/` | the raw screenshots and uiautomator dumps |",
        ...(summary.bottomNav ? ["| `bottom-nav/bar.json`, `bottom-nav/icons/` | the native tab bar in create-app's bar.json format, icons as 96×96 PNG |"] : []),
        "",
        "Values in `pixels` are measured, hence approximate; the app's sources (`app-source/`, linked by `link.mjs`) give the exact ones.",
        "",
        "## Sections",
        "",
        ...summary.sections.map((s) => `- ${String(s.index + 1).padStart(2, "0")} — y ${s.dp.y} dp, ${s.dp.h} dp tall${s.ids.length ? ` · ids: ${s.ids.slice(0, 6).join(", ")}` : ""}${s.texts.length ? ` · "${s.texts.slice(0, 4).join('", "')}"` : ""}`),
        "",
        `${nodes.length} views on the page.`,
        "",
    ]
    return lines.join("\n")
}

