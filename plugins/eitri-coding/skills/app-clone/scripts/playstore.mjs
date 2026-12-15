#!/usr/bin/env node
// Finds an app on Google Play and reads its public listing.
//
//   node playstore.mjs search "<app or store name>" [--limit 5]   → candidates (package, title, developer, site)
//   node playstore.mjs details <package> [--out app-capture/playstore.json] [--icon <file.png>]
//
// The listing gives what the device cannot: the developer's site (the store URL create-app detects the
// platform on), the icon at 512 px (the Console's app icon) and the store screenshots. --hl/--gl pick the
// listing's language and country (default pt_BR / BR).
import { mkdirSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"
import { detailsUrl, parseDetails, parseSearch, rankCandidates, searchUrl } from "./lib/playstore.mjs"

const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
const option = (args, name, fallback) => {
    const i = args.indexOf(name)
    return i >= 0 ? args[i + 1] : fallback
}

async function get(url, binary = false) {
    const res = await fetch(url, { headers: { "user-agent": UA, "accept-language": "pt-BR,pt;q=0.9,en;q=0.8" }, signal: AbortSignal.timeout(30_000) })
    if (!res.ok) throw new Error(`${url} answered ${res.status}`)
    return binary ? Buffer.from(await res.arrayBuffer()) : res.text()
}

async function main(args) {
    const [command, value] = args
    const locale = { hl: option(args, "--hl", "pt_BR"), gl: option(args, "--gl", "BR") }
    if (command === "search" && value) {
        const packages = parseSearch(await get(searchUrl(value, locale))).slice(0, Number(option(args, "--limit", 5)))
        const details = []
        for (const pkg of packages) details.push(parseDetails(await get(detailsUrl(pkg, locale)), pkg))
        const ranked = rankCandidates(value, details).map(({ package: p, title, developer, website, storeHost, icon512, score }) => ({ package: p, title, developer, website, storeHost, icon512, score }))
        console.log(JSON.stringify({ query: value, candidates: ranked }, null, 2))
        return
    }
    if (command === "details" && value) {
        const details = parseDetails(await get(detailsUrl(value, locale)), value)
        const out = option(args, "--out")
        const iconFile = option(args, "--icon")
        if (iconFile && details.icon512) {
            mkdirSync(dirname(iconFile), { recursive: true })
            writeFileSync(iconFile, await get(details.icon512, true))
            details.iconFile = iconFile
        }
        if (out) {
            mkdirSync(dirname(out), { recursive: true })
            writeFileSync(out, JSON.stringify(details, null, 2) + "\n")
        }
        console.log(JSON.stringify(details, null, 2))
        return
    }
    throw new Error('usage: playstore.mjs search "<name>" [--limit 5] | details <package> [--out <file>] [--icon <png>] [--hl pt_BR --gl BR]')
}

main(process.argv.slice(2)).catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
})
