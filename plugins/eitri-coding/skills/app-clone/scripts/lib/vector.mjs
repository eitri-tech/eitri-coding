// Android VectorDrawable → SVG: the app's icons (bottom bar, header, cart, heart…) as the vector files they are,
// ready to recolor and to render to the PNGs the Eitri bottom bar takes.

const num = (v, d = 0) => (v === undefined || v === null || v === "" ? d : Number(String(v).replace(/(dp|dip|px)$/, "")))

function color(value, resolve) {
    if (!value) return null
    const resolved = resolve ? resolve(value) : value
    if (/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(resolved ?? "")) return resolved
    if (/^#[0-9a-f]{3,8}$/i.test(resolved ?? "")) {
        // #ARGB / #AARRGGBB written raw
        let h = resolved.slice(1)
        if (h.length === 4 || h.length === 3) h = [...h].map((c) => c + c).join("")
        return h.length === 8 ? `#${h.slice(2)}${h.slice(0, 2)}` : `#${h}`
    }
    return "currentColor" // a theme attribute the app tints at runtime (?attr/colorControlNormal)
}

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")

/**
 * @param doc      the parsed <vector> element
 * @param resolve  (value) => resolved value, for @color/ references
 */
export function vectorToSvg(doc, resolve) {
    const a = (el, k) => el.attrs[`android:${k}`]
    const width = num(a(doc, "width"), 24)
    const height = num(a(doc, "height"), 24)
    const vw = num(a(doc, "viewportWidth"), width)
    const vh = num(a(doc, "viewportHeight"), height)
    const tint = a(doc, "tint") ? color(a(doc, "tint"), resolve) : null
    // pathData may be a string resource (@string/path_…).
    const data = (el, k) => {
        const v = a(el, k)
        return v && resolve && v.startsWith("@") ? resolve(v) : v
    }
    const render = (el) => {
        if (el.name === "path") {
            const attrs = [`d="${esc(data(el, "pathData") ?? "")}"`]
            const fill = a(el, "fillColor")
            attrs.push(`fill="${fill ? tint ?? color(fill, resolve) : "none"}"`)
            if (a(el, "fillAlpha")) attrs.push(`fill-opacity="${a(el, "fillAlpha")}"`)
            if (a(el, "fillType") === "evenOdd") attrs.push(`fill-rule="evenodd"`)
            const stroke = a(el, "strokeColor")
            if (stroke) {
                attrs.push(`stroke="${tint ?? color(stroke, resolve)}"`, `stroke-width="${num(a(el, "strokeWidth"), 1)}"`)
                if (a(el, "strokeLineCap")) attrs.push(`stroke-linecap="${a(el, "strokeLineCap")}"`)
                if (a(el, "strokeLineJoin")) attrs.push(`stroke-linejoin="${a(el, "strokeLineJoin")}"`)
                if (a(el, "strokeAlpha")) attrs.push(`stroke-opacity="${a(el, "strokeAlpha")}"`)
            }
            // A fill set through <aapt:attr> (a gradient) has no attribute: keep the shape visible.
            if (!fill && !stroke && el.children.some((c) => c.name === "aapt:attr")) attrs[1] = `fill="currentColor"`
            return `<path ${attrs.join(" ")}/>`
        }
        if (el.name === "group") {
            const px = num(a(el, "pivotX"))
            const py = num(a(el, "pivotY"))
            const t = []
            if (a(el, "translateX") || a(el, "translateY")) t.push(`translate(${num(a(el, "translateX"))} ${num(a(el, "translateY"))})`)
            if (a(el, "rotation")) t.push(`rotate(${num(a(el, "rotation"))} ${px} ${py})`)
            if (a(el, "scaleX") || a(el, "scaleY")) t.push(`translate(${px} ${py}) scale(${num(a(el, "scaleX"), 1)} ${num(a(el, "scaleY"), 1)}) translate(${-px} ${-py})`)
            const clip = el.children.find((c) => c.name === "clip-path")
            const inner = el.children.filter((c) => c.name !== "clip-path").map(render).join("")
            const clipId = clip ? `c${Math.abs(hash(data(clip, "pathData") ?? ""))}` : null
            const defs = clip ? `<defs><clipPath id="${clipId}"><path d="${esc(data(clip, "pathData"))}"/></clipPath></defs>` : ""
            return `${defs}<g${t.length ? ` transform="${t.join(" ")}"` : ""}${clipId ? ` clip-path="url(#${clipId})"` : ""}>${inner}</g>`
        }
        return ""
    }
    const body = doc.children.map(render).join("")
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${vw} ${vh}">${body}</svg>`
}

function hash(s) {
    let h = 0
    for (const c of s) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0
    return h
}
