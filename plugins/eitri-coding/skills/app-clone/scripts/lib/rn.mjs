// React Native bundles (assets/index.android.bundle — plain Metro JS, or hermes-dec's decompiled output) read
// for what a rebuild needs: the StyleSheets (named styles with their exact values), lone style objects,
// the navigator's screen names, and where each literal text lives. RN components and styles are React —
// the closest stack to Luminus: View/Text/Image/Pressable and flexbox map almost one to one.

export const STYLE_KEYS = new Set(
    "flex flexDirection flexWrap flexGrow flexShrink flexBasis alignItems alignSelf alignContent justifyContent gap rowGap columnGap position top left right bottom zIndex width height minWidth minHeight maxWidth maxHeight aspectRatio overflow display margin marginTop marginBottom marginLeft marginRight marginHorizontal marginVertical marginStart marginEnd padding paddingTop paddingBottom paddingLeft paddingRight paddingHorizontal paddingVertical paddingStart paddingEnd backgroundColor color opacity borderRadius borderTopLeftRadius borderTopRightRadius borderBottomLeftRadius borderBottomRightRadius borderWidth borderTopWidth borderBottomWidth borderLeftWidth borderRightWidth borderColor borderTopColor borderBottomColor borderStyle fontSize fontWeight fontFamily fontStyle lineHeight letterSpacing textAlign textTransform textDecorationLine includeFontPadding elevation shadowColor shadowOpacity shadowRadius shadowOffset resizeMode tintColor transform".split(" "),
)
const STYLE_ALT = [...STYLE_KEYS].join("|")
const SHEET_START = new RegExp(`\\{\\s*["']?[A-Za-z_$][\\w$]*["']?\\s*:\\s*\\{\\s*["']?(?:${STYLE_ALT})["']?\\s*:`, "g")
const STYLE_START = new RegExp(`\\{\\s*["']?(?:${STYLE_ALT})["']?\\s*:`, "g")

/** Tolerant object-literal reader: literals become values, anything else `{ raw }`. null when it is not an object literal. */
export function parseLiteral(src, start) {
    let i = start
    const ws = () => {
        while (i < src.length && /\s/.test(src[i])) i++
    }
    const string = () => {
        const quote = src[i++]
        let out = ""
        while (i < src.length && src[i] !== quote) {
            if (src[i] === "\\") {
                const next = src[i + 1]
                out += next === "n" ? "\n" : next === "t" ? "\t" : next === "u" ? String.fromCharCode(parseInt(src.slice(i + 2, i + 6), 16)) : next
                i += next === "u" ? 6 : 2
            } else out += src[i++]
            if (quote === "`" && src[i - 1] === "{" && src[i - 2] === "$") return null
        }
        i++
        return out
    }
    const raw = () => {
        const from = i
        let depth = 0
        while (i < src.length) {
            const c = src[i]
            if (c === '"' || c === "'" || c === "`") {
                if (string() === null) return null
                continue
            }
            if ("([{".includes(c)) depth++
            else if (")]}".includes(c)) {
                if (depth === 0) break
                depth--
            } else if (c === "," && depth === 0) break
            i++
            if (i - from > 400) return null
        }
        return { raw: src.slice(from, i).trim() }
    }
    const value = () => {
        ws()
        const c = src[i]
        if (c === "{") return object()
        if (c === "[") {
            i++
            const arr = []
            for (;;) {
                ws()
                if (src[i] === "]") {
                    i++
                    return arr
                }
                const v = value()
                if (v === undefined) return undefined
                arr.push(v)
                ws()
                if (src[i] === ",") i++
                else if (src[i] !== "]") return undefined
            }
        }
        if (c === '"' || c === "'" || c === "`") {
            const s = string()
            return s === null ? undefined : s
        }
        const num = /^-?(?:0x[\da-f]+|\d*\.?\d+(?:e[+-]?\d+)?)(?![\w$])/i.exec(src.slice(i, i + 32))
        if (num) {
            i += num[0].length
            return Number(num[0])
        }
        const word = /^(true|false|null|undefined)(?![\w$])/.exec(src.slice(i, i + 10))
        if (word) {
            i += word[0].length
            return { true: true, false: false, null: null, undefined: null }[word[1]]
        }
        const r = raw()
        return r === null ? undefined : r
    }
    const object = () => {
        i++ // {
        const out = {}
        for (;;) {
            ws()
            if (src[i] === "}") {
                i++
                return out
            }
            let key
            if (src[i] === '"' || src[i] === "'") key = string()
            else if (src.startsWith("...", i)) {
                i += 3
                const r = raw()
                if (!r) return undefined
                ;(out["..."] ??= []).push(r.raw)
                ws()
                if (src[i] === ",") i++
                continue
            } else {
                const m = /^[A-Za-z_$][\w$]*|^\d+/.exec(src.slice(i, i + 80))
                if (!m) return undefined
                key = m[0]
                i += key.length
            }
            ws()
            if (src[i] !== ":") return undefined // shorthand or method: not a data literal
            i++
            const v = value()
            if (v === undefined) return undefined
            out[key] = v
            ws()
            if (src[i] === ",") i++
            else if (src[i] !== "}") return undefined
        }
    }
    if (src[start] !== "{") return null
    const result = object()
    return result === undefined ? null : { value: result, end: i }
}

const isStyle = (o) => o && typeof o === "object" && !Array.isArray(o) && Object.keys(o).filter((k) => k !== "...").length > 0 && Object.keys(o).filter((k) => STYLE_KEYS.has(k)).length / Object.keys(o).filter((k) => k !== "...").length >= 0.6

function lineAt(src, offset, cache) {
    // Line numbers for bundles that have them (decompiled output); minified bundles are one line.
    let line = 1
    let from = 0
    if (cache.last && cache.last.offset <= offset) ({ line, offset: from } = cache.last)
    for (let k = src.indexOf("\n", from); k !== -1 && k < offset; k = src.indexOf("\n", k + 1)) line++
    cache.last = { line, offset }
    return line
}

/**
 * @returns {{ sheets: {offset, line, styles: Record<string, object>}[], styles: {offset, line, style}[] }}
 *   sheets: StyleSheet.create-shaped objects (names → styles); styles: lone style objects (inline styles, Hermes buffers)
 */
export function extractStyles(src, { maxSheets = 5000 } = {}) {
    const sheets = []
    const covered = []
    const cache = {}
    SHEET_START.lastIndex = 0
    for (let m; (m = SHEET_START.exec(src)) && sheets.length < maxSheets; ) {
        const parsed = parseLiteral(src, m.index)
        if (!parsed) continue
        const entries = Object.entries(parsed.value).filter(([k]) => k !== "...")
        const styled = entries.filter(([, v]) => isStyle(v))
        if (styled.length && styled.length / entries.length >= 0.6) {
            sheets.push({ offset: m.index, line: lineAt(src, m.index, cache), styles: Object.fromEntries(styled) })
            covered.push([m.index, parsed.end])
            SHEET_START.lastIndex = parsed.end
        }
    }
    const styles = []
    const inside = (o) => covered.some(([a, b]) => o > a && o < b)
    STYLE_START.lastIndex = 0
    for (let m; (m = STYLE_START.exec(src)) && styles.length < maxSheets * 4; ) {
        if (inside(m.index)) continue
        const parsed = parseLiteral(src, m.index)
        if (!parsed || !isStyle(parsed.value) || Object.keys(parsed.value).length < 2) continue
        styles.push({ offset: m.index, line: lineAt(src, m.index, cache), style: parsed.value })
        STYLE_START.lastIndex = parsed.end
    }
    // Named styles: StyleSheet entries (plain JS) and Hermes register-built styles.
    const named = [...sheets.flatMap((sheet) => Object.entries(sheet.styles).map(([name, style]) => ({ name, offset: sheet.offset, line: sheet.line, style }))), ...(/\br\d+\['[\w$]+'\] = r\d+;/.test(src.slice(0, 2_000_000)) ? hermesNamedStyles(src) : [])]
    return { sheets, styles, named }
}

/**
 * Named styles in hermes-dec output, where a StyleSheet is built one register at a time:
 *   r1 = {'color': null, 'fontSize': 14};  r2 = a0.buttonBg;  r1['color'] = r2;  r0['forgotPasswordTxt'] = r1;
 * Literal values are kept; values read from the theme argument become { raw: "theme.buttonBg" }.
 * @returns {{ name, offset, line, style }[]}
 */
export function hermesNamedStyles(src, { max = 20000 } = {}) {
    const out = []
    const regs = new Map() // register → { style } | { value } | { raw }
    let offset = 0
    let line = 0
    const assignObject = /^\s*r(\d+) = (\{.*\});\s*$/
    const assignValue = /^\s*r(\d+) = (.+);\s*$/
    const setProp = /^\s*r(\d+)\['([\w$]+)'\] = r(\d+);\s*$/
    for (const text of src.split("\n")) {
        line++
        const lineOffset = offset
        offset += text.length + 1
        if (out.length >= max) break
        let m
        if ((m = setProp.exec(text))) {
            const [, target, key, from] = m
            const holder = regs.get(target)
            const value = regs.get(from)
            if (value?.style && Object.keys(value.style).length) {
                // A named style: the register holding a style object stored under a name.
                if (isStyle(value.style)) out.push({ name: key, offset: lineOffset, line, style: value.style })
            } else if (holder?.style && STYLE_KEYS.has(key)) holder.style[key] = value?.raw ? { raw: value.raw } : value && "value" in value ? value.value : { raw: `r${from}` }
            continue
        }
        if ((m = assignObject.exec(text))) {
            const parsed = parseLiteral(m[2], 0)
            regs.set(m[1], parsed ? { style: parsed.value } : { raw: m[2].slice(0, 80) })
            continue
        }
        if ((m = assignValue.exec(text))) {
            const [, reg, expr] = m
            const literal = /^(-?\d+(?:\.\d+)?|'[^']*'|"[^"]*"|true|false|null)$/.exec(expr)
            if (literal) {
                const lit = literal[1]
                const value = /^['"]/.test(lit) ? lit.slice(1, -1) : lit === "null" ? null : lit === "true" ? true : lit === "false" ? false : Number(lit)
                regs.set(reg, { value })
            }
            else {
                const member = /^r(\d+)\.([\w$]+)$/.exec(expr)
                const source = member && regs.get(member[1])
                if (member && source?.raw?.startsWith("theme")) regs.set(reg, { raw: `${source.raw}.${member[2]}` })
                else if (member && source?.raw === "a0") regs.set(reg, { raw: `theme.${member[2]}` })
                else regs.set(reg, { raw: expr === "a0" ? "a0" : expr.slice(0, 80) })
            }
        }
    }
    return out
}

/** Screen names registered in navigators (React Navigation) and the app's registered root components. */
export function screenNames(src) {
    const names = new Set()
    for (const m of src.matchAll(/\bname\s*:\s*["']([A-Z][\w]{2,})["']\s*,\s*(?:component|getComponent|children|options)\b/g)) names.add(m[1])
    // react-native-navigation / Hermes output: registerComponent('Screen', …) and screen constants ({ CHANNEL: 'Channel' }).
    for (const m of src.matchAll(/registerComponent(?:WithRedux)?\(\s*["']([A-Z][\w.]{2,})["']/g)) names.add(m[1])
    const roots = [...src.matchAll(/registerComponent\(\s*["']([\w-]+)["']/g)].map((m) => m[1])
    return { screens: [...names].slice(0, 300), roots }
}

/**
 * A text found as a translation entry ('login.forgot': 'Forgot your password?') is not where the screen draws
 * it: the component refers to the key. Returns the key when the hit is a dictionary entry.
 */
export function translationKey(src, hit) {
    const before = src.slice(Math.max(0, hit.offset - 160), hit.offset)
    const m = /["']([\w$][\w$.\-]*)["']\s*:\s*["'`]$/.exec(before)
    return m && /[.\-_]/.test(m[1]) ? m[1] : null
}

/** Where a visible text is written in the bundle: offsets with a snippet around each (escaped forms too). */
export function findText(src, text, { limit = 5, context = 600 } = {}) {
    if (!text || text.length < 2) return []
    const forms = new Set([text, JSON.stringify(text).slice(1, -1), text.replace(/[^\x00-\x7f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`)])
    const hits = []
    const cache = {}
    for (const form of forms) {
        for (let at = src.indexOf(form); at !== -1 && hits.length < limit; at = src.indexOf(form, at + form.length)) {
            const before = src[at - 1]
            const after = src[at + form.length]
            // A whole literal or a literal that starts with it (labels with ":" or a count appended).
            if (!/["'`>]/.test(before ?? "")) continue
            if (hits.some((h) => Math.abs(h.offset - at) < 50)) continue
            hits.push({ offset: at, line: lineAt(src, at, cache), exact: /["'`<]/.test(after ?? ""), snippet: src.slice(Math.max(0, at - context / 2), at + context / 2) })
        }
    }
    return hits
}
