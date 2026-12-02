#!/usr/bin/env node
import { readdirSync, readFileSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { parseArgs } from "node:util"

const USAGE = `Bump the semver version in an eitri-app.conf.js file.

Usage:
    node bump_version.mjs <patch|minor|major> [path/to/eitri-app.conf.js ...] --message "description"

If no path is given, searches for eitri-app.conf.js in the current directory
and up to 2 levels of subdirectories (node_modules and hidden folders skipped).

Options:
    --message, -m    Version message describing the changes (sets versionMessage)
    --help, -h       Show this help`

const LEVELS = ["patch", "minor", "major"]
const CONF = "eitri-app.conf.js"
const ENTRY_RE = /module\.exports\s*=|export\s+default/
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/
const QUOTES = "'\"`"
// Shared libraries' check_and_push.js reads messageVersion before versionMessage.
const MESSAGE_KEYS = ["versionMessage", "messageVersion"]

function stringEnd(src, start) {
    for (let i = start + 1; i < src.length; i++) {
        if (src[i] === "\\") i++
        else if (src[i] === src[start]) return i + 1
    }
    throw new Error("Unterminated string literal")
}

function skipTrivia(src, i) {
    for (;;) {
        if (/\s/.test(src[i] ?? "")) i++
        else if (src.startsWith("//", i)) i = src.includes("\n", i) ? src.indexOf("\n", i) : src.length
        else if (src.startsWith("/*", i)) i = src.includes("*/", i + 2) ? src.indexOf("*/", i + 2) + 2 : src.length
        else return i
    }
}

// Nested objects such as eitri-app-dependencies also have `version` keys, so only properties of the exported object count.
export function topLevelProperties(src) {
    const entry = ENTRY_RE.exec(src)
    let i = src.indexOf("{", entry ? entry.index : 0)
    const props = new Map()
    let depth = 0
    let expectKey = false
    while (i !== -1 && i < src.length) {
        i = skipTrivia(src, i)
        const ch = src[i]
        if (ch === undefined) break
        if (depth === 1 && expectKey && (ch === "'" || ch === '"' || /[A-Za-z_$]/.test(ch))) {
            expectKey = false
            const keyQuote = ch === "'" || ch === '"' ? ch : ""
            const keyEnd = keyQuote ? stringEnd(src, i) : i + /^[\w$]+/.exec(src.slice(i))[0].length
            const name = keyQuote ? src.slice(i + 1, keyEnd - 1) : src.slice(i, keyEnd)
            const keyStart = i
            i = skipTrivia(src, keyEnd)
            if (src[i] !== ":") continue
            i = skipTrivia(src, i + 1)
            const prop = { keyStart, keyQuote, valueStart: i }
            if (src[i] === "'" || src[i] === '"') {
                prop.valueEnd = stringEnd(src, i)
                prop.quote = src[i]
                prop.value = src.slice(i + 1, prop.valueEnd - 1)
                i = prop.valueEnd
            }
            props.set(name, prop)
            continue
        }
        if (QUOTES.includes(ch)) {
            i = stringEnd(src, i)
            continue
        }
        if ("{[(".includes(ch) && ++depth === 1) expectKey = true
        else if ("}])".includes(ch) && --depth === 0) break
        else if (ch === "," && depth === 1) expectKey = true
        i++
    }
    return props
}

const quoted = (text, quote) => quote + text.replaceAll("\\", "\\\\").replaceAll(quote, `\\${quote}`) + quote
const splice = (src, start, end, text) => src.slice(0, start) + text + src.slice(end)

export function bump(content, level) {
    const prop = topLevelProperties(content).get("version")
    const match = prop?.value === undefined ? null : SEMVER_RE.exec(prop.value)
    if (!match) throw new Error("No semver version found in file")
    const [major, minor, patch] = match.slice(1, 4).map(Number)
    const next = { patch: [major, minor, patch + 1], minor: [major, minor + 1, 0], major: [major + 1, 0, 0] }[level]
    if (!next) throw new Error(`Unknown bump level: ${level}`)
    const newVersion = next.join(".")
    return {
        content: splice(content, prop.valueStart, prop.valueEnd, quoted(newVersion, prop.quote)),
        oldVersion: prop.value,
        newVersion,
    }
}

export function setVersionMessage(content, rawMessage) {
    const message = rawMessage.replace(/\s*[\r\n]+\s*/g, " ").trim()
    const props = topLevelProperties(content)
    const existing = MESSAGE_KEYS.map((key) => props.get(key)).filter(Boolean).sort((a, b) => b.valueStart - a.valueStart)
    if (existing.some((prop) => !prop.quote)) throw new Error("The version message is not a plain string literal")
    if (existing.length) return existing.reduce((src, prop) => splice(src, prop.valueStart, prop.valueEnd, quoted(message, prop.quote)), content)

    const version = props.get("version")
    if (!version?.quote) throw new Error("No version property to place versionMessage after")
    const eol = content.includes("\r\n") ? "\r\n" : "\n"
    const lineStart = content.lastIndexOf("\n", version.keyStart) + 1
    const indent = /^[ \t]*/.exec(content.slice(lineStart))[0]
    const key = `${version.keyQuote}versionMessage${version.keyQuote}`
    const field = `${key}: ${quoted(message, version.quote)}`
    let after = version.valueEnd
    while (content[after] === " " || content[after] === "\t") after++
    if (content[after] !== ",") return splice(content, version.valueEnd, version.valueEnd, `,${eol}${indent}${field}`)
    if (content.startsWith(eol, after + 1)) {
        const at = after + 1 + eol.length
        return splice(content, at, at, `${indent}${field},${eol}`)
    }
    return splice(content, after + 1, after + 1, `${eol}${indent}${field},`)
}

export function findConfFiles(root, depth = 2) {
    const entries = readdirSync(root, { withFileTypes: true })
    const here = entries.some((e) => e.isFile() && e.name === CONF) ? [join(root, CONF)] : []
    if (depth === 0) return here
    const below = entries
        .filter((e) => e.isDirectory() && e.name !== "node_modules" && !e.name.startsWith("."))
        .sort((a, b) => a.name.localeCompare(b.name))
        .flatMap((e) => findConfFiles(join(root, e.name), depth - 1))
    return [...here, ...below]
}

function main(argv) {
    const { values, positionals } = parseArgs({
        args: argv,
        allowPositionals: true,
        options: { message: { type: "string", short: "m" }, help: { type: "boolean", short: "h" } },
    })
    if (values.help || positionals.length === 0) {
        console.log(USAGE)
        return 0
    }
    const [rawLevel, ...paths] = positionals
    const level = rawLevel.toLowerCase()
    if (!LEVELS.includes(level)) {
        console.error(`Error: level must be patch, minor, or major (got '${rawLevel}')`)
        return 1
    }
    const explicit = paths.length > 0
    const files = explicit ? paths : findConfFiles(process.cwd())
    if (/['"]/.test(values.message ?? "")) console.error("Warning: quotes in the message can break CI scripts that run eitri push-version -m '<message>'")
    if (!files.length) {
        console.error(`Error: no ${CONF} found`)
        return 1
    }
    for (const file of files) {
        const original = readFileSync(file, "utf8")
        let result
        try {
            result = bump(original, level)
        } catch (err) {
            if (explicit) throw new Error(`${file}: ${err.message}`)
            console.log(`Skipping ${file}: ${err.message}`)
            continue
        }
        const content = values.message === undefined ? result.content : setVersionMessage(result.content, values.message)
        writeFileSync(file, content)
        const note = values.message === undefined ? "" : ` | message: ${values.message}`
        console.log(`✅ ${file}: ${result.oldVersion} → ${result.newVersion}${note}`)
    }
    return 0
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        process.exitCode = main(process.argv.slice(2))
    } catch (err) {
        console.error(`Error: ${err.message}`)
        process.exitCode = 1
    }
}
