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
const SEMVER_RE = /(?<![\w$])(version\s*:\s*)(['"])(\d+)\.(\d+)\.(\d+)\2/
const VERSION_MSG_RE = /(?<![\w$])(versionMessage\s*:\s*)(['"])((?:\\.|(?!\2)[^\\])*)\2/

export function bump(content, level) {
    const match = SEMVER_RE.exec(content)
    if (!match) throw new Error("No semver version found in file")
    const [major, minor, patch] = match.slice(3, 6).map(Number)
    const next = { patch: [major, minor, patch + 1], minor: [major, minor + 1, 0], major: [major + 1, 0, 0] }[level]
    if (!next) throw new Error(`Unknown bump level: ${level}`)
    const oldVersion = `${major}.${minor}.${patch}`
    const newVersion = next.join(".")
    const quote = match[2]
    return {
        content: content.replace(SEMVER_RE, () => `${match[1]}${quote}${newVersion}${quote}`),
        oldVersion,
        newVersion,
    }
}

const quoted = (message, quote) => quote + message.replaceAll("\\", "\\\\").replaceAll(quote, `\\${quote}`) + quote

export function setVersionMessage(content, message) {
    const existing = VERSION_MSG_RE.exec(content)
    if (existing) return content.replace(VERSION_MSG_RE, () => `${existing[1]}${quoted(message, existing[2])}`)

    const version = SEMVER_RE.exec(content)
    if (!version) return content
    const end = version.index + version[0].length
    const lineStart = content.lastIndexOf("\n", version.index) + 1
    const indent = /^[ \t]*/.exec(content.slice(lineStart))[0]
    const field = `versionMessage: ${quoted(message, version[2])}`
    const comma = content.indexOf(",", end)
    if (comma === -1) return `${content.slice(0, end)},\n${indent}${field}${content.slice(end)}`
    if (content[comma + 1] === "\n") return `${content.slice(0, comma + 2)}${indent}${field},\n${content.slice(comma + 2)}`
    return `${content.slice(0, comma + 1)}\n${indent}${field},${content.slice(comma + 1)}`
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
    const files = paths.length ? paths : findConfFiles(process.cwd())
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
            console.log(`Skipping ${file}: ${err.message}`)
            continue
        }
        const content = values.message === undefined ? result.content : setVersionMessage(result.content, values.message)
        writeFileSync(file, content)
        const note = values.message === undefined ? "" : ` | versionMessage: ${values.message}`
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
