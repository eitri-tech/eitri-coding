#!/usr/bin/env node
// Ties a captured screen to the app's source files ("view source" for a native screen).
//
//   node link.mjs --capture app-capture/<screen> --source app-source
//
// Writes <capture>/sources.json (every view with a text or an id → its layout + css, string resource, code
// location, RN bundle offset + nearby StyleSheets, icon file) and <capture>/SOURCES.md (the same, by section,
// with the measured pixels beside the declared values). Read SOURCES.md first when rebuilding the screen.
import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { linkScreen, loadSource, sourcesMarkdown } from "./lib/link.mjs"

const option = (args, name, fallback) => {
    const i = args.indexOf(name)
    return i >= 0 ? args[i + 1] : fallback
}

function main(args) {
    const capture = option(args, "--capture")
    const source = option(args, "--source", "app-source")
    if (!capture) throw new Error("usage: link.mjs --capture app-capture/<screen> --source app-source")
    const ui = JSON.parse(readFileSync(join(capture, "ui.json"), "utf8"))
    const result = linkScreen(ui, loadSource(source))
    writeFileSync(join(capture, "sources.json"), JSON.stringify(result, null, 2) + "\n")
    writeFileSync(join(capture, "SOURCES.md"), sourcesMarkdown(result, ui))
    console.log(JSON.stringify({ screen: result.screen, coverage: result.coverage, layouts: result.layouts, files: result.files.slice(0, 20), wrote: [join(capture, "sources.json"), join(capture, "SOURCES.md")] }, null, 2))
}

try {
    main(process.argv.slice(2))
} catch (err) {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
}
