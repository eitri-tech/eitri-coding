// Android XML layouts (res/layout*) as the markup of a native screen: each view with its id, its own
// attributes and its style's merged in, every reference resolved, and the CSS those values mean — the
// counterpart of a site capture's DOM with computed styles. In a WebView 1 CSS px = 1 dp, so values carry over.
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join, relative } from "node:path"
import { parseXml } from "./xml.mjs"
import { parseDimension } from "./resources.mjs"

const strip = (k) => k.replace(/^(android|app|tools):/, "")
/** Layouts that ship with AndroidX / Material / other libraries, not the app's own screens. */
export const LIBRARY = /^(abc_|mtrl_|design_|material_|m3_|notification_|select_dialog|support_simple|custom_dialog|browser_actions|exo_|com_facebook|preference|leak_canary|ime_|image_frame$|expand_button$)/

/** Every layout file → { name, file, qualifier, root } plus an index from view id to where it is declared. */
export function readLayouts(root, resources) {
    const res = join(root, "res")
    const layouts = []
    const ids = {}
    if (!existsSync(res)) return { layouts, ids }
    for (const dir of readdirSync(res).filter((d) => d === "layout" || d.startsWith("layout-"))) {
        for (const f of readdirSync(join(res, dir)).filter((f) => f.endsWith(".xml"))) {
            const file = join(res, dir, f)
            let doc
            try {
                doc = parseXml(readFileSync(file, "utf8"))
            } catch {
                continue
            }
            const name = f.replace(/\.xml$/, "")
            const rel = relative(root, file)
            const tree = condense(doc, resources)
            layouts.push({ name, file: rel, qualifier: dir === "layout" ? null : dir.slice(7), library: LIBRARY.test(name), root: tree })
            const visit = (n) => {
                if (n.id) (ids[n.id] ??= []).push({ layout: name, file: rel, line: n.line, tag: n.tag })
                n.children.forEach(visit)
            }
            visit(tree)
        }
    }
    layouts.sort((a, b) => Number(a.library) - Number(b.library) || a.name.localeCompare(b.name))
    return { layouts, ids }
}

/** One view: tag, id, line, resolved attributes (own over style over textAppearance), text, css, children. */
export function condense(el, resources) {
    const own = {}
    for (const [k, v] of Object.entries(el.attrs)) if (!k.startsWith("xmlns") && !k.startsWith("tools:")) own[strip(k)] = resources?.resolve ? resources.resolve(v) : v
    const fromStyle = {}
    const styleName = el.attrs.style?.replace(/^@style\//, "")
    if (styleName && resources?.resolveStyle) for (const [k, v] of Object.entries(resources.resolveStyle(styleName).items)) fromStyle[strip(k)] = v
    const appearance = (own.textAppearance ?? fromStyle.textAppearance)?.replace?.(/^@style\//, "")
    const fromAppearance = {}
    if (appearance && resources?.resolveStyle) for (const [k, v] of Object.entries(resources.resolveStyle(appearance).items)) fromAppearance[strip(k)] = v
    const attrs = { ...fromAppearance, ...fromStyle, ...own }
    const tag = el.name.split(".").pop()
    const node = {
        tag,
        class: el.name,
        line: el.line,
        ...(attrs.id ? { id: String(attrs.id).replace(/^@\+?id\//, "") } : {}),
        ...(styleName ? { style: styleName } : {}),
        ...(el.name === "include" ? { include: String(el.attrs.layout ?? "").replace(/^@layout\//, "") } : {}),
        attrs,
        css: cssOf(tag, attrs, resources),
        children: el.children.filter((c) => c.name && !c.name.startsWith("aapt:")).map((c) => condense(c, resources)),
    }
    if (attrs.text) node.text = attrs.text
    return node
}

const px = (v) => {
    const d = parseDimension(v)
    return d ? `${d.unit === "px" ? d.value : d.value}px` : null
}
const size = (v) => (v === "match_parent" || v === "fill_parent" ? "100%" : v === "wrap_content" ? "auto" : v === "0dp" || v === "0dip" ? "0" : px(v))

const GRAVITY = {
    center: { "align-items": "center", "justify-content": "center", "text-align": "center" },
    center_horizontal: { "align-items": "center", "text-align": "center" },
    center_vertical: { "align-items": "center" },
    start: { "text-align": "start" },
    left: { "text-align": "left" },
    end: { "text-align": "end", "justify-content": "flex-end" },
    right: { "text-align": "right", "justify-content": "flex-end" },
    bottom: { "align-items": "flex-end" },
}

/** The CSS the attributes mean (approximate where Android's model differs: ConstraintLayout constraints are kept as hints). */
export function cssOf(tag, a, resources) {
    const css = {}
    const set = (k, v) => v !== null && v !== undefined && v !== "" && (css[k] = v)
    if (/LinearLayout$/.test(tag) || a.orientation) {
        set("display", "flex")
        set("flex-direction", a.orientation === "horizontal" || (!a.orientation && /LinearLayout$/.test(tag)) ? "row" : "column")
    }
    if (/^(FrameLayout|CoordinatorLayout|MaterialCardView|CardView)$/.test(tag)) set("position", "relative")
    set("width", size(a.layout_width))
    set("height", size(a.layout_height))
    if (a.layout_weight) set("flex", `${a.layout_weight} 1 0`)
    for (const [attr, prop] of [["padding", "padding"], ["layout_margin", "margin"]]) {
        if (a[attr]) set(prop, px(a[attr]))
        for (const [side, css2] of [["Top", "top"], ["Bottom", "bottom"], ["Start", "left"], ["Left", "left"], ["End", "right"], ["Right", "right"]]) if (a[`${attr}${side}`]) set(`${prop}-${css2}`, px(a[`${attr}${side}`]))
        if (a[`${attr}Horizontal`]) (set(`${prop}-left`, px(a[`${attr}Horizontal`])), set(`${prop}-right`, px(a[`${attr}Horizontal`])))
        if (a[`${attr}Vertical`]) (set(`${prop}-top`, px(a[`${attr}Vertical`])), set(`${prop}-bottom`, px(a[`${attr}Vertical`])))
    }
    for (const g of String(a.gravity ?? "").split("|").filter(Boolean)) Object.assign(css, GRAVITY[g] ?? {})
    if (a.layout_gravity) set("align-self", /center/.test(a.layout_gravity) ? "center" : /end|right|bottom/.test(a.layout_gravity) ? "flex-end" : "flex-start")
    if (a.textSize) set("font-size", px(a.textSize))
    if (a.textColor) set("color", a.textColor)
    if (a.textStyle) {
        if (/bold/.test(a.textStyle)) set("font-weight", "700")
        if (/italic/.test(a.textStyle)) set("font-style", "italic")
    }
    if (a.textFontWeight) set("font-weight", String(a.textFontWeight))
    const family = a.fontFamily
    if (family) {
        set("font-family", String(family).replace(/^@font\//, ""))
        const weight = /black/.test(family) ? 900 : /extrabold|extra_bold/.test(family) ? 800 : /semibold|semi_bold/.test(family) ? 600 : /bold/.test(family) ? 700 : /medium/.test(family) ? 500 : /light/.test(family) ? 300 : /thin/.test(family) ? 100 : null
        if (weight && !css["font-weight"]) set("font-weight", String(weight))
    }
    if (a.textAllCaps === "true") set("text-transform", "uppercase")
    if (a.letterSpacing) set("letter-spacing", `${Number(a.letterSpacing)}em`)
    if (a.lineHeight) set("line-height", px(a.lineHeight))
    if (a.lineSpacingExtra) set("line-height", `calc(1.2em + ${px(a.lineSpacingExtra)})`)
    if (a.maxLines) set("-webkit-line-clamp", String(a.maxLines))
    if (a.ellipsize) set("text-overflow", "ellipsis")
    if (a.visibility === "gone") set("display", "none")
    if (a.visibility === "invisible") set("visibility", "hidden")
    if (a.alpha) set("opacity", String(a.alpha))
    if (a.elevation || a.cardElevation) set("box-shadow", `elevation ${a.elevation ?? a.cardElevation}`)
    if (a.cardCornerRadius) set("border-radius", px(a.cardCornerRadius))
    if (a.cornerRadius) set("border-radius", px(a.cornerRadius))
    if (a.cardBackgroundColor) set("background-color", a.cardBackgroundColor)
    if (a.backgroundTint) set("background-color", a.backgroundTint)
    if (a.strokeColor) set("border-color", a.strokeColor)
    if (a.strokeWidth) set("border-width", px(a.strokeWidth))
    if (a.scaleType) set("object-fit", /centerCrop/.test(a.scaleType) ? "cover" : /fitCenter|centerInside/.test(a.scaleType) ? "contain" : /fitXY/.test(a.scaleType) ? "fill" : "none")
    if (a.adjustViewBounds === "true") set("height", css.height === "auto" ? "auto" : css.height)
    if (a.layout_constraintDimensionRatio) set("aspect-ratio", ratio(a.layout_constraintDimensionRatio))
    const constraints = Object.keys(a).filter((k) => k.startsWith("layout_constraint") && !k.endsWith("DimensionRatio"))
    if (constraints.length) set("--constraints", constraints.map((k) => `${k.replace("layout_constraint", "")}=${a[k]}`).join(" "))
    const background = a.background
    if (background) {
        if (/^#/.test(background)) set("background-color", background)
        else {
            const name = String(background).replace(/^@(drawable|color)\//, "")
            const shape = resources?.drawables?.shapes?.[name]
            if (shape) {
                if (shape.fill) set("background-color", shape.fill)
                if (shape.gradient) set("background-image", `linear-gradient(${(90 - (shape.gradient.angle ?? 0) + 360) % 360}deg, ${[shape.gradient.start, shape.gradient.center, shape.gradient.end].filter(Boolean).join(", ")})`)
                if (shape.stroke?.width) set("border", `${shape.stroke.width}px ${shape.stroke.dash ? "dashed" : "solid"} ${shape.stroke.color}`)
                const r = shape.radius
                if (r?.all !== undefined) set("border-radius", `${r.all}px`)
                else if (r && Object.keys(r).length) set("border-radius", `${r.topLeft ?? 0}px ${r.topRight ?? 0}px ${r.bottomRight ?? 0}px ${r.bottomLeft ?? 0}px`)
                if (shape.shape === "oval") set("border-radius", "9999px")
            } else set("background", `drawable:${name}`)
        }
    }
    if (a.src || a.srcCompat) set("--src", String(a.src ?? a.srcCompat).replace(/^@(drawable|mipmap)\//, "drawable:"))
    if (a.tint || a.iconTint) set("--tint", a.tint ?? a.iconTint)
    return css
}

function ratio(value) {
    const m = /^(?:[HW],)?\s*([\d.]+)(?::([\d.]+))?$/.exec(String(value))
    return m ? (m[2] ? `${m[1]} / ${m[2]}` : m[1]) : value
}

/** res/menu: toolbar actions, drawer entries and bottom navigation items — id, title, icon. */
export function readMenus(root, resources) {
    const res = join(root, "res")
    const menus = []
    if (!existsSync(res)) return menus
    for (const dir of readdirSync(res).filter((d) => d === "menu" || d.startsWith("menu-"))) {
        for (const f of readdirSync(join(res, dir)).filter((f) => f.endsWith(".xml"))) {
            const file = join(res, dir, f)
            let doc
            try {
                doc = parseXml(readFileSync(file, "utf8"))
            } catch {
                continue
            }
            const items = []
            const visit = (el) => {
                for (const c of el.children) {
                    if (c.name === "item") {
                        const a = (k) => c.attrs[`android:${k}`] ?? c.attrs[`app:${k}`]
                        items.push({
                            id: String(a("id") ?? "").replace(/^@\+?id\//, "") || null,
                            title: resources?.resolve ? resources.resolve(a("title")) : a("title"),
                            icon: a("icon") ? String(a("icon")).replace(/^@(drawable|mipmap)\//, "") : null,
                            showAsAction: a("showAsAction") ?? null,
                            line: c.line,
                        })
                    }
                    visit(c)
                }
            }
            visit(doc)
            menus.push({ name: f.replace(/\.xml$/, ""), file: relative(root, file), qualifier: dir === "menu" ? null : dir.slice(5), items })
        }
    }
    return menus
}
