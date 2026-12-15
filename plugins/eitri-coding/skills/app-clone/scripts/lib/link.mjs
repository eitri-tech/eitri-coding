// "View source" for a native screen: each view the capture saw (ui.json) tied to where the app's files declare
// it — the Views layout and its resolved css (by resource id, or by its text), the string resource behind a
// text and the code that uses it (jadx sources: R.string.name or its numeric id, which R8 inlines), the place
// in a React Native bundle that writes the text and the StyleSheets next to it, the icon file an ImageView
// draws. This is what lets a rebuild read the screen's code the way it reads a site's DOM.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { findText, translationKey } from "./rn.mjs"
import { parseXml } from "./xml.mjs"

const readJson = (file, fallback = null) => (existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : fallback)

/** Loads what linking needs from a source bundle, once per run. */
export function loadSource(dir) {
    const index = readJson(join(dir, "layouts", "index.json"), { layouts: [], ids: {} })
    const layoutCache = new Map()
    const layout = (name, qualifier) => {
        const key = `${name}${qualifier ? `-${qualifier}` : ""}`
        if (!layoutCache.has(key)) layoutCache.set(key, readJson(join(dir, "layouts", `${key}.json`)))
        return layoutCache.get(key)
    }
    const strings = {}
    for (const locale of ["default", "pt", "pt-BR", "en"]) {
        const values = readJson(join(dir, "strings", `${locale}.json`))
        if (values) for (const [name, value] of Object.entries(values)) (strings[norm(value)] ??= new Set()).add(name)
    }
    // R8 inlines R.string.x as its id: public.xml (apktool) maps names to ids.
    const ids = {}
    const publicXml = join(dir, "decoded", "res", "values", "public.xml")
    if (existsSync(publicXml)) for (const el of parseXml(readFileSync(publicXml, "utf8")).children) if (el.attrs.type === "string" || el.attrs.type === "id" || el.attrs.type === "drawable") ids[`${el.attrs.type}/${el.attrs.name}`] = parseInt(el.attrs.id, 16)
    const appSources = existsSync(join(dir, "code", "app-sources.txt")) ? readFileSync(join(dir, "code", "app-sources.txt"), "utf8").split("\n").filter(Boolean) : []
    const codeCache = new Map()
    const code = (rel) => {
        if (!codeCache.has(rel)) codeCache.set(rel, existsSync(join(dir, rel)) ? readFileSync(join(dir, rel), "utf8") : "")
        return codeCache.get(rel)
    }
    const bundleFile = ["code/bundle.js", "code/bundle.decompiled.js"].find((f) => existsSync(join(dir, f)))
    const bundle = bundleFile ? readFileSync(join(dir, bundleFile), "utf8") : null
    const rnStyles = readJson(join(dir, "rn", "styles.json"), { sheets: [], styles: [], named: [] })
    const namedStyles = new Map()
    for (const n of rnStyles.named ?? []) namedStyles.set(n.name, [...(namedStyles.get(n.name) ?? []), n])
    const drawables = readJson(join(dir, "drawables.json"), { vectors: {}, raster: {}, shapes: {} })
    const menus = readJson(join(dir, "menus.json"), [])
    return { dir, index, layout, strings, ids, appSources, code, bundle, bundleFile, rnStyles, namedStyles, drawables, menus, layoutScore: new Map() }
}

// Prop and API names that also name styles somewhere in a large bundle: never read as a style reference.
const PROP_NAMES = new Set("style styles children default testID props theme id key value onPress onChange bind jsx jsxs createElement current length push apply call then data item index title label text type name source uri width height color size".split(" "))

const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase()

function findInTree(root, test, path = []) {
    if (!root) return null
    if (test(root)) return { node: root, path }
    for (const [i, child] of (root.children ?? []).entries()) {
        const hit = findInTree(child, test, [...path, i])
        if (hit) return hit
    }
    return null
}

const summarize = (node) => ({ tag: node.tag, ...(node.id ? { id: node.id } : {}), ...(node.style ? { style: node.style } : {}), line: node.line, css: node.css })

function asset(src, drawables) {
    const name = String(src ?? "").replace(/^drawable:/, "")
    if (!name) return null
    if (drawables.vectors?.[name]) return { kind: "vector", file: drawables.vectors[name].svg }
    if (drawables.raster?.[name]) return { kind: "raster", file: `decoded/${drawables.raster[name].file}` }
    if (drawables.shapes?.[name]) return { kind: "shape", ...drawables.shapes[name] }
    return { kind: "unknown", name }
}

/** Every place a node of the capture is declared, best first. */
export function linkNode(node, src, { maxCode = 4 } = {}) {
    const found = []
    // 1. Views: the resource id names the layout(s) that declare the view — the screen's own layout first
    //    (the one declaring most of the ids on screen; linkScreen fills layoutScore).
    const decls = [...((node.id && src.index.ids[node.id]) || [])].sort((a, b) => (src.layoutScore.get(b.layout) ?? 0) - (src.layoutScore.get(a.layout) ?? 0))
    for (const decl of decls.slice(0, 3)) {
        const entry = src.index.layouts.find((l) => l.file === decl.file)
        const tree = src.layout(decl.layout, entry?.qualifier)
        const hit = findInTree(tree?.root, (n) => n.id === node.id)
        if (hit) {
            const css = hit.node.css ?? {}
            found.push({ via: "id", layout: decl.layout, file: decl.file, ...summarize(hit.node), ...(css["--src"] ? { asset: asset(css["--src"], src.drawables) } : {}) })
        }
    }
    const text = node.text || node.desc
    // Menu items (bottom navigation, toolbar actions, drawer): title, id and icon file.
    for (const menu of src.menus) {
        const item = menu.items.find((i) => (node.id && i.id === node.id) || (text && i.title && norm(i.title) === norm(text)))
        if (item) found.push({ via: "menu", file: menu.file, menu: menu.name, line: item.line, id: item.id, title: item.title, ...(item.icon ? { asset: asset(item.icon, src.drawables) } : {}) })
    }
    if (text) {
        const names = [...(src.strings[norm(text)] ?? [])]
        // 2. Views without an id: a layout that writes the same text.
        if (!found.length) {
            for (const l of src.index.layouts.filter((l) => !l.library).slice(0, 400)) {
                const tree = src.layout(l.name, l.qualifier)
                const hit = findInTree(tree?.root, (n) => n.text && norm(n.text) === norm(text))
                if (hit) {
                    found.push({ via: "text", layout: l.name, file: l.file, ...summarize(hit.node) })
                    if (found.length >= 2) break
                }
            }
        }
        // 3. Code that uses the string (jadx: Compose, adapters, programmatic views), by name, numeric id or literal.
        if (src.appSources.length && (names.length || text.length > 3)) {
            const needles = [...names.flatMap((n) => [`R.string.${n}`, ...(src.ids[`string/${n}`] ? [String(src.ids[`string/${n}`])] : [])]), ...(names.length ? [] : [JSON.stringify(text)])]
            let hits = 0
            for (const rel of src.appSources) {
                const content = src.code(rel)
                for (const needle of needles) {
                    const at = content.indexOf(needle)
                    if (at < 0) continue
                    const line = content.slice(0, at).split("\n").length
                    found.push({ via: names.length ? `string:${names[0]}` : "literal", file: rel, line, snippet: content.split("\n").slice(Math.max(0, line - 4), line + 6).join("\n") })
                    hits++
                    break
                }
                if (hits >= maxCode) break
            }
        }
        // 4. React Native: the literal in the bundle, and the styles written next to it. A literal that is a
        //    translation entry leads to its key, and the key to the component that renders it.
        if (src.bundle) {
            const near = (offset) =>
                [...src.rnStyles.sheets.map((s) => ({ ...s, kind: "sheet" })), ...src.rnStyles.styles.map((s) => ({ ...s, kind: "style" }))]
                    .map((s) => ({ ...s, distance: Math.abs(s.offset - offset) }))
                    .filter((s) => s.distance < 6000)
                    .sort((a, b) => a.distance - b.distance)
                    .slice(0, 3)
                    .map(({ kind, offset: o, line, styles, style, distance }) => ({ kind, offset: o, line, distance, ...(styles ? { styles } : { style }) }))
            // `styles.forgotPasswordTxt` / r18.forgotPasswordTxt in the snippet: the named style, nearest definition first.
            const namedIn = (snippet, offset) => {
                const result = {}
                for (const [, name] of snippet.matchAll(/(?:\.|\[')([A-Za-z_$][\w$]{2,})\b/g)) {
                    if (result[name] || PROP_NAMES.has(name)) continue
                    // Same module: a StyleSheet is defined a little above the component that uses it.
                    const defs = (src.namedStyles.get(name) ?? []).filter((d) => Math.abs(d.offset - offset) < 120_000).sort((a, b) => Math.abs(a.offset - offset) - Math.abs(b.offset - offset))
                    if (defs.length) result[name] = { line: defs[0].line, style: defs[0].style }
                }
                return result
            }
            const hits = findText(src.bundle, text, { limit: 3, context: 700 })
            const keys = [...new Set(hits.map((h) => translationKey(src.bundle, h)).filter(Boolean))]
            for (const key of keys.slice(0, 1)) {
                // Every language's dictionary repeats the key as an object key ('login.forgot': '…'): skip those.
                const isDictionaryKey = (u) => /^["']\s*:/.test(src.bundle.slice(u.offset + key.length, u.offset + key.length + 6))
                const uses = findText(src.bundle, key, { limit: 400, context: 900 }).filter((u) => !isDictionaryKey(u) && translationKey(src.bundle, u) === null)
                for (const use of uses.slice(0, 2)) found.push({ via: `bundle:i18n:${key}`, file: src.bundleFile, offset: use.offset, line: use.line, snippet: use.snippet, styles: namedIn(use.snippet, use.offset), nearStyles: near(use.offset) })
            }
            for (const hit of hits.filter((h) => !translationKey(src.bundle, h)).slice(0, 2)) found.push({ via: "bundle", file: src.bundleFile, offset: hit.offset, line: hit.line, exact: hit.exact, snippet: hit.snippet, styles: namedIn(hit.snippet, hit.offset), nearStyles: near(hit.offset) })
            if (keys.length && !found.some((f) => f.via.startsWith("bundle"))) found.push({ via: "i18n-key", keys })
        }
        if (names.length) found.push({ via: "string-resource", names })
    }
    return found
}

/**
 * @param ui   a capture's ui.json
 * @param src  loadSource(...)
 */
export function linkScreen(ui, src) {
    const nodes = ui.nodes.filter((n) => n.id || n.text || n.desc)
    for (const n of nodes) for (const d of (n.id && src.index.ids[n.id]) || []) src.layoutScore.set(d.layout, (src.layoutScore.get(d.layout) ?? 0) + 1)
    const linked = nodes.map((n) => ({ path: n.path, ...(n.id ? { id: n.id } : {}), ...(n.text ? { text: n.text } : {}), ...(n.desc ? { desc: n.desc } : {}), type: n.type, dp: n.dp, pixels: n.pixels, sources: linkNode(n, src) }))
    const withSource = linked.filter((n) => n.sources.some((s) => s.via !== "string-resource" && s.via !== "i18n-key"))
    return {
        screen: ui.name,
        stack: ui.stack,
        nodes: linked,
        coverage: { views: linked.length, linked: withSource.length, share: linked.length ? Math.round((withSource.length / linked.length) * 100) / 100 : 0 },
        layouts: [...new Set(linked.flatMap((n) => n.sources.filter((s) => s.layout).map((s) => s.layout)))],
        files: [...new Set(linked.flatMap((n) => n.sources.filter((s) => s.file && !s.layout).map((s) => s.file)))],
    }
}

export function sourcesMarkdown(result, ui) {
    const lines = [`# ${result.screen} — sources`, "", `Stack on this screen: ${result.stack?.stack ?? "?"}. ${result.coverage.linked} of ${result.coverage.views} views with a text or an id are tied to a source file (${Math.round(result.coverage.share * 100)}%).`, ""]
    if (result.layouts.length) lines.push(`Layouts: ${result.layouts.map((l) => `\`layouts/${l}.json\``).join(", ")}`, "")
    if (result.files.length) lines.push(`Code: ${result.files.slice(0, 12).map((f) => `\`${f}\``).join(", ")}`, "")
    for (const section of ui.sections ?? []) {
        const y0 = section.dp.y
        const y1 = y0 + section.dp.h
        const inSection = result.nodes.filter((n) => n.dp && n.dp.y >= y0 && n.dp.y < y1)
        if (!inSection.length) continue
        lines.push(`## Section ${String(section.index + 1).padStart(2, "0")} (y ${y0} dp, ${section.dp.h} dp) — \`${section.image}\``, "")
        for (const n of inSection.slice(0, 40)) {
            const label = n.text ?? n.desc ?? ""
            const best = n.sources.find((s) => s.via !== "string-resource" && s.via !== "i18n-key")
            const where = best ? `${best.layout ? `layout \`${best.layout}\` ${best.tag}` : `\`${best.file}\``}${best.line ? `:${best.line}` : ""} (${best.via})${best.asset?.file ? ` icon \`${best.asset.file}\`` : ""}` : "no source (data from the API, or drawn by code not read at this level)"
            const css = best?.css
                ? ` — ${Object.entries(best.css).filter(([k]) => !k.startsWith("--constraints")).map(([k, v]) => `${k}: ${v}`).join("; ")}`
                : best?.styles && Object.keys(best.styles).length
                  ? ` — ${Object.entries(best.styles).map(([name, s]) => `${name} ${JSON.stringify(s.style)}`).join("; ")}`
                  : ""
            const px = n.pixels ? ` · measured: bg ${n.pixels.background ?? "-"}, fg ${n.pixels.foreground ?? "-"}${n.pixels.fontSizeApprox ? `, ~${n.pixels.fontSizeApprox}px` : ""}${n.pixels.radius ? `, radius ~${n.pixels.radius}` : ""}` : ""
            lines.push(`- ${n.type}${n.id ? ` #${n.id}` : ""}${label ? ` "${label.slice(0, 60)}"` : ""} @ ${n.dp.x},${n.dp.y} ${n.dp.w}×${n.dp.h} → ${where}${css}${px}`)
        }
        lines.push("")
    }
    return lines.join("\n")
}
