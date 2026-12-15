// Reads a uiautomator dump (`adb shell uiautomator dump`) into the app's view tree in dp — the native
// equivalent of the DOM a site capture keeps: class, resource id, text, content description, state and box.
// Also finds the structure a rebuild starts from: the app's area on screen, its top bar, its scrolling
// container, its bottom navigation, and whether the screen is really a WebView.
import { parseXml } from "./xml.mjs"

const BOUNDS = /\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/
const SYSTEM_PACKAGES = /^(com\.android\.systemui|android)$/

export function parseBounds(text) {
    const m = BOUNDS.exec(text ?? "")
    if (!m) return null
    const [x1, y1, x2, y2] = m.slice(1).map(Number)
    return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
}

const shortClass = (cls = "") => cls.split(".").pop()
const bool = (value) => value === "true"

/**
 * @param xml       the dump
 * @param density   the screen's dpi (wm density): px × 160 / density = dp
 * @returns {{ nodes: object[], root: object|null }} nodes flattened in document order, each with `path` (indexes)
 *          and `parent` (the parent's path), px `box` and dp `dp`
 */
export function parseUiDump(xml, { density = 160 } = {}) {
    const doc = parseXml(xml)
    const scale = 160 / density
    const nodes = []
    const visit = (el, path, parent) => {
        if (el.name !== "node") {
            el.children.forEach((c, i) => visit(c, [...path, i], parent))
            return
        }
        const box = parseBounds(el.attrs.bounds)
        const id = el.attrs["resource-id"] || ""
        const node = {
            path: path.join("."),
            parent,
            class: el.attrs.class ?? "",
            type: shortClass(el.attrs.class),
            package: el.attrs.package ?? "",
            id: id.includes(":id/") ? id.split(":id/")[1] : id,
            ...(id ? { resourceId: id } : {}),
            text: el.attrs.text ?? "",
            desc: el.attrs["content-desc"] ?? "",
            clickable: bool(el.attrs.clickable),
            scrollable: bool(el.attrs.scrollable),
            selected: bool(el.attrs.selected),
            checked: bool(el.attrs.checked),
            enabled: el.attrs.enabled !== "false",
            password: bool(el.attrs.password),
            box,
            dp: box && { x: round(box.x * scale), y: round(box.y * scale), w: round(box.w * scale), h: round(box.h * scale) },
            children: [],
        }
        nodes.push(node)
        el.children.forEach((c, i) => visit(c, [...path, i], node.path))
    }
    visit(doc, [], null)
    const byPath = new Map(nodes.map((n) => [n.path, n]))
    for (const n of nodes) if (n.parent !== null) byPath.get(n.parent)?.children.push(n.path)
    return { nodes, root: nodes[0] ?? null }
}

const round = (n) => Math.round(n * 10) / 10
const area = (b) => (b ? Math.max(0, b.w) * Math.max(0, b.h) : 0)
const inside = (a, b) => a && b && a.x >= b.x - 1 && a.y >= b.y - 1 && a.x + a.w <= b.x + b.w + 1 && a.y + a.h <= b.y + b.h + 1

/** The package that owns most of the screen (the app in front), unless one is given. */
export function foregroundPackage(nodes) {
    const share = new Map()
    for (const n of nodes) if (!SYSTEM_PACKAGES.test(n.package) && n.parent === null) share.set(n.package, (share.get(n.package) ?? 0) + area(n.box))
    if (!share.size) for (const n of nodes) if (!SYSTEM_PACKAGES.test(n.package)) share.set(n.package, (share.get(n.package) ?? 0) + area(n.box))
    return [...share.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null
}

/**
 * The parts of the screen a rebuild starts from.
 * @returns {{ package, appBox, webview, topBar, scroll, bottomNav, texts }}
 */
export function screenStructure(nodes, { packageName, screen } = {}) {
    const pkg = packageName ?? foregroundPackage(nodes)
    const own = nodes.filter((n) => n.package === pkg && n.box && area(n.box) > 0)
    // The app's area: its top-level windows (status and navigation bars are other packages).
    const tops = own.filter((n) => !own.some((m) => m.path === n.parent))
    const appBox = tops.length
        ? tops.reduce((acc, n) => {
              const x1 = Math.min(acc.x, n.box.x)
              const y1 = Math.min(acc.y, n.box.y)
              const x2 = Math.max(acc.x + acc.w, n.box.x + n.box.w)
              const y2 = Math.max(acc.y + acc.h, n.box.y + n.box.h)
              return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 }
          }, tops[0].box)
        : screen ?? null
    const appArea = area(appBox)

    const webviews = own.filter((n) => /WebView$/.test(n.class))
    const webviewShare = webviews.reduce((max, n) => Math.max(max, area(n.box) / Math.max(1, appArea)), 0)

    const scrollables = own.filter((n) => n.scrollable && !/HorizontalScrollView|ViewPager/.test(n.class) && n.box.h > n.box.w * 0.5)
    const scroll = scrollables.sort((a, b) => area(b.box) - area(a.box))[0] ?? null

    const bottomNav = findBottomNav(own, appBox)
    const topBar =
        own.find((n) => /(Toolbar|AppBarLayout|ActionBar)/.test(n.class) && n.box.y <= appBox.y + 4) ??
        (scroll && scroll.box.y > appBox.y + 8 ? { synthetic: true, box: { x: appBox.x, y: appBox.y, w: appBox.w, h: scroll.box.y - appBox.y } } : null)

    const texts = own.filter((n) => n.text || n.desc).map((n) => ({ path: n.path, id: n.id, text: n.text || n.desc, isDesc: !n.text, dp: n.dp, clickable: n.clickable }))
    return {
        package: pkg,
        appBox,
        webview: webviewShare >= 0.6 ? { share: round(webviewShare), path: webviews[0].path } : null,
        topBar: topBar && { path: topBar.path ?? null, box: topBar.box },
        scroll: scroll && { path: scroll.path, box: scroll.box, class: scroll.type },
        bottomNav,
        texts,
    }
}

/**
 * The bottom navigation: a BottomNavigationView/NavigationBarView, or else a row of 3–5 clickable items of
 * equal height glued to the bottom of the app's area (React Native, Compose and Flutter tab bars).
 */
export function findBottomNav(own, appBox) {
    const items = (container) =>
        own
            .filter((n) => n.clickable && inside(n.box, container.box) && n.path !== container.path && n.box.w < container.box.w * 0.6)
            .filter((n, _, all) => !all.some((m) => m !== n && inside(n.box, m.box) && area(m.box) > area(n.box))) // outermost clickables
            .sort((a, b) => a.box.x - b.box.x)
    const describe = (container, list) => ({
        path: container.path ?? null,
        box: container.box,
        native: Boolean(container.class && /(BottomNavigationView|NavigationBarView)$/.test(container.class)),
        items: list.map((n, index) => {
            const label = labelOf(n, own)
            return { index, path: n.path, id: n.id, label, box: n.box, selected: n.selected || own.some((m) => m.selected && inside(m.box, n.box)) }
        }),
    })
    const nativeBar = own.find((n) => /(BottomNavigationView|NavigationBarView)$/.test(n.class))
    if (nativeBar) return describe(nativeBar, items(nativeBar))
    if (!appBox) return null
    const bottomEdge = appBox.y + appBox.h
    const candidates = own.filter((n) => n.clickable && n.box.h < appBox.h * 0.15 && n.box.y + n.box.h >= bottomEdge - appBox.h * 0.08 && n.box.w < appBox.w * 0.6)
    const rows = new Map()
    for (const n of candidates) {
        const key = Math.round(n.box.y / 8)
        rows.set(key, [...(rows.get(key) ?? []), n])
    }
    const row = [...rows.values()].filter((r) => r.length >= 3 && r.length <= 6).sort((a, b) => b[0].box.y - a[0].box.y)[0]
    if (!row) return null
    const sorted = row.sort((a, b) => a.box.x - b.box.x)
    const x = sorted[0].box.x
    const y = Math.min(...sorted.map((n) => n.box.y))
    const right = Math.max(...sorted.map((n) => n.box.x + n.box.w))
    const bottom = Math.max(...sorted.map((n) => n.box.y + n.box.h))
    return describe({ path: null, box: { x, y, w: right - x, h: bottom - y } }, sorted)
}

function labelOf(node, own) {
    if (node.text) return node.text
    const child = own.find((m) => m.text && inside(m.box, node.box))
    return child?.text || node.desc || own.find((m) => m.desc && inside(m.box, node.box))?.desc || ""
}
