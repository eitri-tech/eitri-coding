// A small XML parser for the files app-clone reads: uiautomator dumps and the resources and layouts apktool decodes.
// Elements, attributes, text and CDATA. No DTDs or namespaces beyond keeping prefixed names as written
// (`android:textSize`). Not a validator: it reads well-formed machine output.

const ENTITIES = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }

export function decodeEntities(text) {
    return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name) => {
        if (name[0] === "#") {
            const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
            return Number.isFinite(code) ? String.fromCodePoint(code) : whole
        }
        return ENTITIES[name.toLowerCase()] ?? whole
    })
}

/** @returns {{ name: string, attrs: Record<string,string>, children: object[], text: string, line: number }} the root element */
export function parseXml(source) {
    const root = { name: "#document", attrs: {}, children: [], text: "", line: 1 }
    const stack = [root]
    let i = 0
    let line = 1
    const advance = (to) => {
        for (let k = i; k < to; k++) if (source.charCodeAt(k) === 10) line++
        i = to
    }
    while (i < source.length) {
        const lt = source.indexOf("<", i)
        if (lt < 0) {
            stack.at(-1).text += decodeEntities(source.slice(i))
            break
        }
        if (lt > i) stack.at(-1).text += decodeEntities(source.slice(i, lt))
        advance(lt)
        if (source.startsWith("<!--", i)) {
            const end = source.indexOf("-->", i + 4)
            advance(end < 0 ? source.length : end + 3)
        } else if (source.startsWith("<![CDATA[", i)) {
            const end = source.indexOf("]]>", i + 9)
            stack.at(-1).text += source.slice(i + 9, end < 0 ? source.length : end)
            advance(end < 0 ? source.length : end + 3)
        } else if (source[i + 1] === "?" || source[i + 1] === "!") {
            const end = source.indexOf(">", i)
            advance(end < 0 ? source.length : end + 1)
        } else if (source[i + 1] === "/") {
            const end = source.indexOf(">", i)
            const name = source.slice(i + 2, end).trim()
            // Close up to the matching element (tolerates an unclosed child).
            for (let s = stack.length - 1; s > 0; s--) {
                if (stack[s].name === name) {
                    stack.length = s
                    break
                }
            }
            advance(end < 0 ? source.length : end + 1)
        } else {
            const tag = /^<([^\s/>]+)/.exec(source.slice(i, i + 256))
            if (!tag) {
                stack.at(-1).text += "<"
                advance(i + 1)
                continue
            }
            const element = { name: tag[1], attrs: {}, children: [], text: "", line }
            let j = i + tag[0].length
            const attr = /\s*([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')|\s*(\/?>)/y
            let selfClosing = false
            for (;;) {
                attr.lastIndex = j
                const m = attr.exec(source)
                if (!m) {
                    // Malformed tag: skip to its end.
                    const end = source.indexOf(">", j)
                    j = end < 0 ? source.length : end + 1
                    break
                }
                j = attr.lastIndex
                if (m[5]) {
                    selfClosing = m[5] === "/>"
                    break
                }
                element.attrs[m[1]] = decodeEntities(m[3] ?? m[4] ?? "")
            }
            stack.at(-1).children.push(element)
            advance(j)
            if (!selfClosing) stack.push(element)
        }
    }
    return root.children.find((c) => c.name) ?? root
}

/** Depth-first walk: fn(node, parents). */
export function walk(node, fn, parents = []) {
    fn(node, parents)
    for (const child of node.children ?? []) walk(child, fn, [...parents, node])
}
