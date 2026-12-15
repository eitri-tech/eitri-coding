// The app's design system from its Android resources, as apktool decodes them (`apktool d -s`): colors,
// dimensions, styles and the app theme with every reference resolved, fonts, strings per language, drawable
// shapes (radius, fill, stroke) and vector icons. This is what a site capture's used.css is for a site:
// exact values, nothing measured.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { basename, extname, join, relative } from "node:path"
import { parseXml } from "./xml.mjs"
import { vectorToSvg } from "./vector.mjs"

const ANDROID_COLORS = { white: "#FFFFFF", black: "#000000", transparent: "#00000000", darker_gray: "#AAAAAA" }
const DENSITY_RANK = { xxxhdpi: 6, xxhdpi: 5, xhdpi: 4, hdpi: 3, mdpi: 2, nodpi: 1, anydpi: 7 }

/** Android color literal (#RGB, #ARGB, #RRGGBB, #AARRGGBB) → CSS #RRGGBB or #RRGGBBAA. */
export function normalizeColor(value) {
    const m = /^#([0-9a-f]{3,8})$/i.exec(String(value ?? "").trim())
    if (!m) return null
    let h = m[1].toUpperCase()
    if (h.length === 3) h = "FF" + [...h].map((c) => c + c).join("")
    else if (h.length === 4) h = [...h].map((c) => c + c).join("")
    else if (h.length === 6) h = "FF" + h
    else if (h.length !== 8) return null
    const alpha = h.slice(0, 2)
    return alpha === "FF" ? `#${h.slice(2)}` : `#${h.slice(2)}${alpha}`
}

/** "16dp" / "14sp" / "1px" / "0.5dip" → { value, unit }. CSS px equal dp in a WebView, so dp and sp map 1:1. */
export function parseDimension(value) {
    const m = /^(-?[\d.]+)(dp|dip|sp|px|pt|mm|in)?$/.exec(String(value ?? "").trim())
    if (!m) return null
    return { value: Number(m[1]), unit: m[2] === "dip" ? "dp" : m[2] ?? "dp" }
}

function qualifierInfo(dir) {
    const parts = dir.split("-").slice(1)
    const api = Number(parts.find((p) => /^v\d+$/.test(p))?.slice(1) ?? 0)
    const night = parts.includes("night")
    const locale = parts.find((p) => /^[a-z]{2}$/.test(p) || /^b\+/.test(p))
    const region = parts.find((p) => /^r[A-Z]{2}$/.test(p))
    const other = parts.filter((p) => !/^v\d+$/.test(p) && p !== "night" && p !== locale && p !== region)
    return { api, night, locale: locale ? `${locale}${region ? `-${region.slice(1)}` : ""}` : null, other }
}

const listXml = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".xml")).map((f) => join(dir, f)) : [])

/**
 * @param root  apktool's output folder (holds AndroidManifest.xml and res/)
 */
export function readResources(root) {
    const res = join(root, "res")
    const dirs = existsSync(res) ? readdirSync(res).filter((d) => statSync(join(res, d)).isDirectory()) : []
    // values: default + API overlays (higher API wins), no other qualifiers. night apart; strings per locale.
    const valueDirs = dirs.filter((d) => d === "values" || d.startsWith("values-")).map((d) => ({ d, ...qualifierInfo(d) }))
    const base = valueDirs.filter((v) => !v.night && !v.locale && !v.other.length).sort((a, b) => a.api - b.api)
    const night = valueDirs.filter((v) => v.night && !v.locale && !v.other.length).sort((a, b) => a.api - b.api)
    const raw = { color: {}, dimen: {}, string: {}, style: {}, integer: {}, bool: {}, attr: {} }
    const rawNight = { color: {}, style: {} }
    const strings = {}
    const read = (target, file, { stringsOnly, locale } = {}) => {
        const doc = parseXml(readFileSync(file, "utf8"))
        for (const el of doc.children) {
            const name = el.attrs.name
            if (!name) continue
            const type = el.name === "item" ? el.attrs.type : el.name
            if (stringsOnly) {
                if (type === "string") (strings[locale] ??= {})[name] = el.text
                continue
            }
            if (type === "string") (strings.default ??= {})[name] = el.text
            if (type === "style") {
                const items = {}
                for (const item of el.children) if (item.name === "item" && item.attrs.name) items[item.attrs.name] = item.text.trim()
                target.style[name] = { parent: el.attrs.parent ?? (name.includes(".") ? name.slice(0, name.lastIndexOf(".")) : null), items, file: relative(root, file), line: el.line }
            } else if (target[type] && type !== "style") target[type][name] = { value: el.text.trim(), file: relative(root, file), line: el.line }
        }
    }
    for (const v of base) for (const f of listXml(join(res, v.d))) read(raw, f)
    for (const v of night) for (const f of listXml(join(res, v.d))) read({ ...raw, ...rawNight, dimen: {}, string: {}, integer: {}, bool: {}, attr: {} }, f)
    for (const v of valueDirs.filter((v) => v.locale && !v.night)) for (const f of listXml(join(res, v.d))) read(raw, f, { stringsOnly: true, locale: v.locale })

    const manifest = readManifest(root)
    const appTheme = manifest.theme?.replace(/^@style\//, "") ?? null
    const ctx = { raw, appTheme }
    const colors = {}
    for (const name of Object.keys(raw.color)) colors[name] = resolveValue(`@color/${name}`, ctx)
    const colorLists = readColorLists(res, dirs, ctx)
    Object.assign(colors, Object.fromEntries(Object.entries(colorLists).map(([k, v]) => [k, v.default])))
    const dimens = {}
    for (const name of Object.keys(raw.dimen)) dimens[name] = resolveValue(`@dimen/${name}`, ctx)
    const nightColors = {}
    for (const name of Object.keys(rawNight.color)) nightColors[name] = normalizeColor(rawNight.color[name].value) ?? rawNight.color[name].value

    const theme = appTheme ? resolveStyle(appTheme, ctx) : null
    const fonts = readFonts(root, res, dirs)
    const drawables = readDrawables(root, res, dirs, ctx)
    return {
        manifest,
        theme: theme && { name: appTheme, ...theme },
        colors,
        nightColors,
        colorLists,
        dimens,
        styles: Object.fromEntries(Object.keys(raw.style).filter((n) => !/^(Base\.|Platform\.|TextAppearance\.(AppCompat|MaterialComponents|Material3|Design)|Widget\.(AppCompat|MaterialComponents|Material3|Design)|ThemeOverlay\.(AppCompat|MaterialComponents|Material3)|Theme\.(AppCompat|MaterialComponents|Material3|Design))/.test(n)).map((n) => [n, resolveStyle(n, ctx)])),
        strings,
        fonts,
        drawables,
        resolve: (value) => resolveValue(value, ctx),
        resolveStyle: (name) => resolveStyle(name, ctx),
    }
}

/** Resolves @color/@dimen/@string/@integer/@bool references and ?attr theme attributes to final values. */
export function resolveValue(value, ctx, depth = 0) {
    if (value === undefined || value === null) return null
    const v = String(value).trim()
    if (depth > 12) return v
    let m
    if ((m = /^@android:color\/(\w+)$/.exec(v))) return ANDROID_COLORS[m[1]] ?? v
    if ((m = /^@(?:\+)?(color|dimen|string|integer|bool)\/([\w.]+)$/.exec(v))) {
        const entry = ctx.raw[m[1]]?.[m[2]]
        if (!entry) return v
        return resolveValue(entry.value, ctx, depth + 1)
    }
    if ((m = /^\?(?:attr\/)?([\w:.]+)$/.exec(v))) {
        if (!ctx.appTheme) return v
        const items = (ctx.themeItems ??= styleChain(ctx.appTheme, ctx).items)
        const hit = items[m[1]] ?? items[`android:${m[1]}`] ?? items[m[1].replace(/^android:/, "")]
        return hit === undefined ? v : resolveValue(hit, ctx, depth + 1)
    }
    if (/^#[0-9a-f]{3,8}$/i.test(v)) return normalizeColor(v)
    return v
}

/** A style's own items merged over its app-level parents, unresolved. `inherits`: the first library parent. */
function styleChain(name, ctx) {
    const chain = []
    let current = name?.replace(/^@style\//, "")
    const seen = new Set()
    while (current && ctx.raw.style[current] && !seen.has(current)) {
        seen.add(current)
        chain.unshift(ctx.raw.style[current])
        current = ctx.raw.style[current].parent?.replace(/^@style\//, "").replace(/^@android:style\//, "android:") || null
    }
    const items = {}
    for (const s of chain) Object.assign(items, s.items)
    return { items, inherits: current ?? null, file: chain.at(-1)?.file ?? null, line: chain.at(-1)?.line ?? null }
}

/** A style with its app-level parents merged (library parents named in `inherits`), references resolved. */
export function resolveStyle(name, ctx) {
    const { items, ...rest } = styleChain(name, ctx)
    return { items: Object.fromEntries(Object.entries(items).map(([k, v]) => [k, resolveValue(v, ctx)])), ...rest }
}

export function readManifest(root) {
    const file = join(root, "AndroidManifest.xml")
    if (!existsSync(file)) return {}
    const doc = parseXml(readFileSync(file, "utf8"))
    const app = doc.children.find((c) => c.name === "application")
    const activities = []
    const links = []
    for (const el of app?.children ?? []) {
        if (!/^(activity|activity-alias)$/.test(el.name)) continue
        const name = el.attrs["android:name"]
        let launcher = false
        for (const filter of el.children.filter((c) => c.name === "intent-filter")) {
            const actions = filter.children.filter((c) => c.name === "action").map((c) => c.attrs["android:name"])
            const categories = filter.children.filter((c) => c.name === "category").map((c) => c.attrs["android:name"])
            if (actions.includes("android.intent.action.MAIN") && categories.includes("android.intent.category.LAUNCHER")) launcher = true
            if (!actions.includes("android.intent.action.VIEW")) continue
            const data = filter.children.filter((c) => c.name === "data")
            const schemes = data.map((d) => d.attrs["android:scheme"]).filter(Boolean)
            const hosts = data.map((d) => d.attrs["android:host"]).filter(Boolean)
            const paths = data.flatMap((d) => [d.attrs["android:path"], d.attrs["android:pathPrefix"], d.attrs["android:pathPattern"]]).filter(Boolean)
            links.push({ activity: name, autoVerify: filter.attrs["android:autoVerify"] === "true", schemes, hosts, paths })
        }
        activities.push({ name, launcher, theme: el.attrs["android:theme"] ?? null, screenOrientation: el.attrs["android:screenOrientation"] ?? null })
    }
    return {
        package: doc.attrs.package ?? null,
        versionName: doc.attrs["android:versionName"] ?? null,
        theme: app?.attrs["android:theme"] ?? null,
        label: app?.attrs["android:label"] ?? null,
        icon: app?.attrs["android:icon"] ?? null,
        usesCleartext: app?.attrs["android:usesCleartextTraffic"] ?? null,
        networkSecurityConfig: app?.attrs["android:networkSecurityConfig"] ?? null,
        activities,
        links,
    }
}

function readColorLists(res, dirs, ctx) {
    const out = {}
    for (const d of dirs.filter((d) => d === "color" || /^color-v\d+$/.test(d))) {
        for (const file of listXml(join(res, d))) {
            const doc = parseXml(readFileSync(file, "utf8"))
            if (doc.name !== "selector") continue
            const states = doc.children
                .filter((c) => c.name === "item")
                .map((c) => ({
                    states: Object.keys(c.attrs).filter((k) => k.startsWith("android:state_")).map((k) => `${k.replace("android:state_", "")}=${c.attrs[k]}`),
                    color: resolveValue(c.attrs["android:color"], ctx),
                    alpha: c.attrs["android:alpha"] ?? c.attrs["app:alpha"] ?? null,
                }))
            out[basename(file, ".xml")] = { states, default: states.find((s) => !s.states.length)?.color ?? states.at(-1)?.color ?? null }
        }
    }
    return out
}

function readFonts(root, res, dirs) {
    const fonts = []
    for (const d of dirs.filter((d) => d === "font" || d.startsWith("font-"))) {
        for (const f of readdirSync(join(res, d))) {
            const file = join(res, d, f)
            if (/\.(ttf|otf)$/i.test(f)) fonts.push({ name: basename(f, extname(f)), file: relative(root, file), source: "res/font" })
            else if (f.endsWith(".xml")) {
                const doc = parseXml(readFileSync(file, "utf8"))
                const attr = (el, k) => el.attrs[`android:${k}`] ?? el.attrs[`app:${k}`]
                const query = attr(doc, "fontProviderQuery")
                if (query) {
                    const params = Object.fromEntries(query.split("&").map((p) => p.split("=")))
                    fonts.push({ name: basename(f, ".xml"), family: params.name ?? query, weight: Number(params.weight) || null, source: "google-fonts (downloadable)", file: relative(root, file) })
                } else {
                    const members = doc.children.filter((c) => c.name === "font").map((c) => ({ font: attr(c, "font")?.replace("@font/", ""), weight: Number(attr(c, "fontWeight")) || null, style: attr(c, "fontStyle") ?? null }))
                    fonts.push({ name: basename(f, ".xml"), family: basename(f, ".xml"), members, source: "font-family", file: relative(root, file) })
                }
            }
        }
    }
    const assets = join(root, "assets")
    const walkAssets = (dir) => {
        if (!existsSync(dir)) return
        for (const f of readdirSync(dir)) {
            const full = join(dir, f)
            if (statSync(full).isDirectory()) walkAssets(full)
            else if (/\.(ttf|otf|woff2?)$/i.test(f)) fonts.push({ name: basename(f, extname(f)), file: relative(root, full), source: "assets" })
        }
    }
    walkAssets(assets)
    return fonts
}

function readDrawables(root, res, dirs, ctx) {
    const xml = {}
    const raster = {}
    for (const d of dirs.filter((d) => d.startsWith("drawable") || d.startsWith("mipmap"))) {
        const density = d.split("-").find((p) => DENSITY_RANK[p]) ?? "mdpi"
        if (d.includes("night")) continue
        for (const f of readdirSync(join(res, d))) {
            const name = f.replace(/(\.9)?\.(png|webp|jpg|xml)$/i, "")
            const file = join(res, d, f)
            if (f.endsWith(".xml")) {
                if (!xml[name] || DENSITY_RANK[density] > xml[name].rank) xml[name] = { file, rank: DENSITY_RANK[density] ?? 0 }
            } else if (!raster[name] || DENSITY_RANK[density] > raster[name].rank) raster[name] = { file: relative(root, file), density, rank: DENSITY_RANK[density] ?? 0, ninePatch: f.includes(".9.") }
        }
    }
    const shapes = {}
    const vectors = {}
    const other = {}
    for (const [name, { file }] of Object.entries(xml)) {
        let doc
        try {
            doc = parseXml(readFileSync(file, "utf8"))
        } catch {
            continue
        }
        const rel = relative(root, file)
        if (doc.name === "vector") vectors[name] = { file: rel, svg: vectorToSvg(doc, (v) => resolveValue(v, ctx)) }
        else if (doc.name === "shape") shapes[name] = { file: rel, ...describeShape(doc, ctx) }
        else other[name] = { file: rel, kind: doc.name, summary: summarizeDrawable(doc, ctx) }
    }
    return { shapes, vectors, raster: Object.fromEntries(Object.entries(raster).map(([k, v]) => [k, { file: v.file, density: v.density, ninePatch: v.ninePatch }])), other }
}

/** <shape>: what CSS needs — fill, gradient, stroke, corner radii, padding. */
export function describeShape(doc, ctx) {
    const attr = (el, k) => el?.attrs[`android:${k}`]
    const child = (n) => doc.children.find((c) => c.name === n)
    const dim = (v) => parseDimension(resolveValue(v, ctx))?.value ?? null
    const corners = child("corners")
    const radius = corners && {
        all: dim(attr(corners, "radius")),
        topLeft: dim(attr(corners, "topLeftRadius")),
        topRight: dim(attr(corners, "topRightRadius")),
        bottomLeft: dim(attr(corners, "bottomLeftRadius")),
        bottomRight: dim(attr(corners, "bottomRightRadius")),
    }
    const stroke = child("stroke")
    const gradient = child("gradient")
    const padding = child("padding")
    return {
        shape: attr(doc, "shape") ?? "rectangle",
        fill: resolveValue(attr(child("solid"), "color"), ctx),
        gradient: gradient && { start: resolveValue(attr(gradient, "startColor"), ctx), center: resolveValue(attr(gradient, "centerColor"), ctx), end: resolveValue(attr(gradient, "endColor"), ctx), angle: Number(attr(gradient, "angle") ?? 0), type: attr(gradient, "type") ?? "linear" },
        stroke: stroke && { width: dim(attr(stroke, "width")), color: resolveValue(attr(stroke, "color"), ctx), dash: dim(attr(stroke, "dashWidth")) },
        radius: radius && Object.fromEntries(Object.entries(radius).filter(([, v]) => v !== null)),
        padding: padding && Object.fromEntries(["left", "top", "right", "bottom"].map((k) => [k, dim(attr(padding, k))]).filter(([, v]) => v !== null)),
    }
}

function summarizeDrawable(doc, ctx) {
    if (doc.name === "selector") return doc.children.filter((c) => c.name === "item").map((c) => ({ states: Object.keys(c.attrs).filter((k) => k.includes("state_")).map((k) => `${k.split("state_")[1]}=${c.attrs[k]}`), drawable: c.attrs["android:drawable"] ?? null, color: resolveValue(c.attrs["android:color"], ctx) }))
    if (doc.name === "layer-list") return doc.children.filter((c) => c.name === "item").map((c) => ({ drawable: c.attrs["android:drawable"] ?? null, shape: c.children.find((s) => s.name === "shape") ? describeShape(c.children.find((s) => s.name === "shape"), ctx) : null, inset: ["left", "top", "right", "bottom"].map((k) => c.attrs[`android:${k}`] ?? null) }))
    if (doc.name === "ripple") {
        const item = doc.children.find((c) => c.name === "item")
        const shape = item?.children.find((s) => s.name === "shape")
        return { ripple: resolveValue(doc.attrs["android:color"], ctx), content: shape ? describeShape(shape, ctx) : item?.attrs["android:drawable"] ?? null }
    }
    if (doc.name === "inset") return { drawable: doc.attrs["android:drawable"] ?? null, insets: ["insetLeft", "insetTop", "insetRight", "insetBottom"].map((k) => doc.attrs[`android:${k}`] ?? null) }
    return null
}
