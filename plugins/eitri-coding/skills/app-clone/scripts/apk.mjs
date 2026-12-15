#!/usr/bin/env node
// The app's own files, read like a site's HTML/CSS/JS: which stack it is, then its design system, its layouts,
// its code (when authorized), its backend and integrations — into a source bundle beside the APK.
//
//   node apk.mjs stack   --source app-source            → app-source/stack.json (and prints it)
//   node apk.mjs extract --source app-source [--no-jadx] [--no-hermes]
//
// `app-source/` comes from `device.mjs pull` (apk/*.apk + authorization.json). What extract reads depends on
// the authorization level recorded there (lib/authorization.mjs): `resources` reads the UI declarations,
// `code` adds the code. Output (all under app-source/):
//
//   stack.json            stack, frameworks with evidence, React Native/Hermes, web root
//   decoded/              apktool's output: AndroidManifest.xml, res/, assets/ (no smali)
//   tokens.json           theme (resolved), colors (+ night), color lists, dimens, app styles, fonts, shapes
//   manifest.json         package, activities, launcher, deep-link/App Link hosts and paths
//   layouts/index.json    every layout and the view ids it declares; layouts/<name>.json: the tree with css
//   icons/<name>.svg      vector drawables as SVG; drawables.json: raster drawables (best density) and others
//   fonts/                the app's font files; strings/<locale>.json: its texts per language
//   web/                  Cordova/Capacitor HTML/CSS/assets (JS too at `code`): clone it with site-clone
//   endpoints.json        platform (VTEX account / Wake / Shopify shop), hosts, API path shapes,
//                         integrations (create-app's catalog), native SDKs
//   code/                 (code level) dex strings, jadx sources, the RN bundle (Hermes decompiled)
//   rn/                   (code level, React Native) styles.json (StyleSheets), screens.json, assets.json
//   README.md             what was found and how to read it for this stack (references/stacks.md)
import { execFileSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { basename, join, relative } from "node:path"
import { allows, readAuthorization } from "./lib/authorization.mjs"
import { printableStrings, readDex } from "./lib/dex.mjs"
import { scanEndpoints } from "./lib/endpoints.mjs"
import { readLayouts, readMenus } from "./lib/layouts.mjs"
import { readResources } from "./lib/resources.mjs"
import { extractStyles, screenNames } from "./lib/rn.mjs"
import { detectStack } from "./lib/stack.mjs"
import { openZip } from "./lib/zip.mjs"
import { ensure } from "./tools.mjs"

const option = (args, name, fallback) => {
    const i = args.indexOf(name)
    return i >= 0 ? args[i + 1] : fallback
}
const writeJson = (file, value) => {
    mkdirSync(join(file, ".."), { recursive: true })
    writeFileSync(file, JSON.stringify(value, null, 2) + "\n")
}
const log = (msg) => process.stderr.write(`app-clone: ${msg}\n`)

function apks(source) {
    const dir = join(source, "apk")
    if (!existsSync(dir)) throw new Error(`${dir} is missing: device.mjs pull <package> --out ${source} --level …`)
    const files = readdirSync(dir).filter((f) => f.endsWith(".apk")).sort((a, b) => (a === "base.apk" ? -1 : b === "base.apk" ? 1 : a.localeCompare(b)))
    if (!files.length) throw new Error(`no .apk in ${dir}`)
    return files.map((f) => ({ name: f, path: join(dir, f), zip: openZip(readFileSync(join(dir, f))) }))
}

function dexOf(archives) {
    const strings = []
    const types = []
    for (const a of archives)
        for (const e of a.zip.entries.filter((e) => /^classes\d*\.dex$/.test(e.name))) {
            try {
                const dex = readDex(a.zip.read(e))
                strings.push(...dex.strings)
                types.push(...dex.types)
            } catch (err) {
                log(`${a.name}/${e.name}: ${err.message}`)
            }
        }
    return { strings, types }
}

function stack(source, { withTypes }) {
    const archives = apks(source)
    const names = archives.flatMap((a) => a.zip.entries.map((e) => e.name))
    const read = (name) => {
        for (const a of archives) if (a.zip.has(name)) return a.zip.read(name)
        return null
    }
    const types = withTypes ? dexOf(archives).types : []
    // After extract, apktool's output names the layouts even when the APK shortened their paths.
    const res = join(source, "decoded", "res")
    const decodedLayouts = existsSync(res) ? readdirSync(res).filter((d) => d === "layout" || d.startsWith("layout-")).flatMap((d) => readdirSync(join(res, d)).map((f) => `${d}/${f}`)) : null
    const result = { apks: archives.map((a) => a.name), ...detectStack({ names, read, types, decodedLayouts }) }
    writeJson(join(source, "stack.json"), result)
    return { result, archives }
}

function run(cmd, args, { timeout = 900_000 } = {}) {
    return execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, timeout, stdio: ["ignore", "pipe", "pipe"] })
}

function walkFiles(dir, filter, out = []) {
    if (!existsSync(dir)) return out
    for (const f of readdirSync(dir)) {
        const full = join(dir, f)
        if (statSync(full).isDirectory()) walkFiles(full, filter, out)
        else if (filter(full)) out.push(full)
    }
    return out
}

const TEXT_ASSET = /\.(json|xml|properties|txt|html?|css|plist|yaml|yml|conf|config)$/i

async function extract(source, args) {
    const auth = readAuthorization(source)
    const code = allows(auth, "code")
    const { result: stackInfo, archives } = stack(source, { withTypes: code })
    log(`stack: ${stackInfo.primary} (${stackInfo.frameworks.map((f) => f.id).join(", ") || "nothing recognized"})`)

    // 1. Resources and manifest (apktool, no sources). Splits' raster drawables are merged in by density.
    const decoded = join(source, "decoded")
    const apktool = await ensure("apktool")
    rmSync(decoded, { recursive: true, force: true })
    run(apktool.cmd, [...apktool.args, "d", "-s", "-f", "-o", decoded, archives[0].path])
    for (const a of archives.slice(1)) {
        for (const e of a.zip.entries.filter((e) => /^res\/(drawable|mipmap)[^/]*\/[^/]+\.(png|webp|jpg)$/i.test(e.name))) {
            const target = join(decoded, e.name)
            if (existsSync(target)) continue
            mkdirSync(join(target, ".."), { recursive: true })
            writeFileSync(target, a.zip.read(e))
        }
    }

    const { result: decodedStack } = stack(source, { withTypes: code })
    Object.assign(stackInfo, decodedStack)
    const resources = readResources(decoded)
    const { strings, drawables, fonts, manifest } = resources
    writeJson(join(source, "manifest.json"), manifest)
    for (const [locale, values] of Object.entries(strings)) writeJson(join(source, "strings", `${locale}.json`), values)
    mkdirSync(join(source, "icons"), { recursive: true })
    for (const [name, v] of Object.entries(drawables.vectors)) writeFileSync(join(source, "icons", `${name}.svg`), v.svg)
    writeJson(join(source, "drawables.json"), { shapes: drawables.shapes, raster: drawables.raster, other: drawables.other, vectors: Object.fromEntries(Object.entries(drawables.vectors).map(([k, v]) => [k, { file: v.file, svg: `icons/${k}.svg` }])) })
    mkdirSync(join(source, "fonts"), { recursive: true })
    const copiedFonts = []
    for (const f of fonts) {
        if (!f.file || !/\.(ttf|otf|woff2?)$/i.test(f.file)) continue
        const target = join(source, "fonts", basename(f.file))
        cpSync(join(decoded, f.file), target)
        copiedFonts.push({ ...f, copy: relative(source, target) })
    }
    writeJson(join(source, "tokens.json"), {
        theme: resources.theme,
        colors: resources.colors,
        nightColors: resources.nightColors,
        colorLists: resources.colorLists,
        dimens: resources.dimens,
        styles: resources.styles,
        fonts: [...copiedFonts, ...fonts.filter((f) => !f.file || !/\.(ttf|otf|woff2?)$/i.test(f.file))],
        shapes: drawables.shapes,
    })

    // 2. Layouts: the markup of Views screens.
    const { layouts, ids } = readLayouts(decoded, resources)
    rmSync(join(source, "layouts"), { recursive: true, force: true })
    for (const l of layouts) writeJson(join(source, "layouts", `${l.name}${l.qualifier ? `-${l.qualifier}` : ""}.json`), l)
    writeJson(join(source, "menus.json"), readMenus(decoded, resources))
    writeJson(join(source, "layouts", "index.json"), { layouts: layouts.map((l) => ({ name: l.name, qualifier: l.qualifier, file: l.file, ...(l.library ? { library: true } : {}) })), ids })

    // 3. Web stacks: the app is HTML/CSS/JS — the same input site-clone reads.
    if (stackInfo.web) {
        const root = join(decoded, stackInfo.web.root)
        const target = join(source, "web")
        rmSync(target, { recursive: true, force: true })
        cpSync(root, target, { recursive: true, filter: (f) => code || !/\.(m?js|map)$/i.test(f) })
    }

    // 4. Endpoints: text resources and text assets at `resources`; DEX, the RN bundle, native libraries at `code`.
    const sources = []
    sources.push({ file: "res/values (strings)", strings: Object.values(strings).flatMap((s) => Object.values(s)) })
    for (const f of walkFiles(join(decoded, "assets"), (f) => TEXT_ASSET.test(f) && statSync(f).size < 5_000_000)) sources.push({ file: relative(decoded, f), strings: [readFileSync(f, "utf8")] })
    for (const f of walkFiles(join(decoded, "res", "xml"), (f) => f.endsWith(".xml"))) sources.push({ file: relative(decoded, f), strings: [readFileSync(f, "utf8")] })
    let dexTypes = []
    const notes = []
    if (code) {
        mkdirSync(join(source, "code"), { recursive: true })
        const dex = dexOf(archives)
        dexTypes = dex.types
        sources.push({ file: "classes*.dex", strings: dex.strings })
        writeFileSync(join(source, "code", "dex-strings.txt"), dex.strings.filter((s) => s.length >= 3 && s.length <= 400 && /[a-z]/i.test(s) && !/^[L\[][\w/$;[]+;?$/.test(s)).join("\n"))
        for (const a of archives)
            for (const e of a.zip.entries.filter((e) => /^lib\/(arm64-v8a|x86_64)\/libapp\.so$/.test(e.name)).slice(0, 1)) sources.push({ file: `${a.name}/${e.name}`, strings: printableStrings(a.zip.read(e), 8) })
        if (stackInfo.web) for (const f of walkFiles(join(source, "web"), (f) => /\.m?js$/.test(f) && statSync(f).size < 20_000_000)) sources.push({ file: relative(source, f), strings: [readFileSync(f, "utf8")] })

        // 4a. React Native: the bundle, decompiled when it is Hermes bytecode; its styles and screens.
        if (stackInfo.reactNative?.bundle) {
            const bundle = join(decoded, stackInfo.reactNative.bundle)
            let js = null
            if (stackInfo.reactNative.hermes && !args.includes("--no-hermes")) {
                const target = join(source, "code", "bundle.decompiled.js")
                try {
                    const hermes = await ensure("hermes-dec")
                    log(`decompiling Hermes bytecode v${stackInfo.reactNative.hermes.bytecodeVersion} (minutes for a large app)…`)
                    run(hermes.cmd, [...hermes.args, bundle, target], { timeout: 3_600_000 })
                    js = readFileSync(target, "utf8")
                } catch (err) {
                    notes.push(`Hermes decompilation failed (${String(err.message).split("\n")[0]}): bytecode v${stackInfo.reactNative.hermes.bytecodeVersion} may be newer than hermes-dec supports. Styles and texts then come from the capture and the string table.`)
                }
            } else if (!stackInfo.reactNative.hermes) {
                cpSync(bundle, join(source, "code", "bundle.js"))
                js = readFileSync(bundle, "utf8")
            }
            if (js) {
                sources.push({ file: "React Native bundle", strings: [js] })
                const styles = extractStyles(js)
                writeJson(join(source, "rn", "styles.json"), styles)
                writeJson(join(source, "rn", "screens.json"), screenNames(js))
                log(`React Native: ${styles.sheets.length} StyleSheets, ${styles.styles.length} lone style objects`)
            }
            // RN packs images as drawables named after their source path (src_assets_images_logo.png).
            writeJson(join(source, "rn", "assets.json"), Object.fromEntries(Object.entries(drawables.raster).filter(([k]) => /^(src|app|assets|node_modules)_/.test(k))))
        }

        // 4b. Native code: jadx sources (Views and Compose screens; Compose UI exists only here).
        if (["views", "compose", "webview-shell"].includes(stackInfo.primary) && !args.includes("--no-jadx")) {
            const jadx = await ensure("jadx")
            const out = join(source, "code", "jadx")
            log("decompiling with jadx (a few minutes)…")
            try {
                run(jadx.cmd, [...jadx.args, "--no-res", "--show-bad-code", "-j", "4", "-d", out, ...archives.filter((a) => a.zip.entries.some((e) => /\.dex$/.test(e.name))).map((a) => a.path)], { timeout: 3_600_000 })
            } catch (err) {
                // jadx exits non-zero when some methods fail to decompile: the rest is still written.
                if (!existsSync(join(out, "sources"))) notes.push(`jadx failed: ${String(err.message).split("\n")[0]}`)
            }
            // The app's own classes: its package, plus what R8 moved out of it (defpackage/, one- or two-letter
            // packages). Libraries keep their names (androidx, kotlin, com/google…) and are left out.
            const pkg = (manifest.package ?? "").split(".").slice(0, 2).join("/")
            const LIB = /^code\/jadx\/sources\/(android|androidx|kotlin|kotlinx|java|javax|j\$|dalvik|okhttp3|okio|retrofit2|coil3?|io\/(reactivex|ktor|sentry|branch|grpc)|dagger|org\/(jetbrains|intellij|apache|json|slf4j|chromium|bouncycastle|conscrypt|koin)|com\/(google|facebook|squareup|bumptech|airbnb|github|fasterxml|appsflyer|adjust|braze|onesignal|android|microsoft|amazon)|net\/(sqlcipher|zetetic)|timber)\//
            const all = walkFiles(join(out, "sources"), (f) => f.endsWith(".java")).map((f) => relative(source, f))
            const own = all.filter((f) => (pkg && f.startsWith(`code/jadx/sources/${pkg}/`)) || /^code\/jadx\/sources\/(defpackage|[a-z]{1,2})\//.test(f) || !LIB.test(f))
            writeFileSync(join(source, "code", "app-sources.txt"), own.join("\n"))
        }
    }
    const endpoints = scanEndpoints(sources, { types: dexTypes })
    writeJson(join(source, "endpoints.json"), { level: auth.level, ...endpoints })

    const summary = {
        package: manifest.package,
        version: manifest.versionName,
        level: auth.level,
        stack: stackInfo,
        theme: resources.theme ? Object.fromEntries(Object.entries(resources.theme.items).filter(([k]) => /(color|Color|font|Font|shape|Shape|windowBackground|statusBar)/.test(k)).slice(0, 40)) : null,
        counts: { colors: Object.keys(resources.colors).length, styles: Object.keys(resources.styles).length, layouts: layouts.length, ids: Object.keys(ids).length, vectors: Object.keys(drawables.vectors).length, fonts: fonts.length, locales: Object.keys(strings) },
        platform: endpoints.platform,
        integrations: endpoints.integrations.map((i) => `${i.name} (${i.support})`),
        sdks: endpoints.sdks.map((s) => s.name),
        appLinks: [...new Set(manifest.links?.flatMap((l) => l.hosts) ?? [])],
        notes,
    }
    writeFileSync(join(source, "README.md"), readme(summary))
    return summary
}

function readme(s) {
    const st = s.stack
    const guide = {
        views: "Views: start from `layouts/` — each screen's views with resolved attributes and `css`. `link.mjs` maps the capture's resource ids to them. Java/Kotlin behind them (adapters, click handlers) in `code/jadx` (code level).",
        compose: "Jetpack Compose: the UI is Kotlin code — `code/jadx` (code level; search `code/app-sources.txt` for the screen's texts' string ids, `link.mjs` does it). Colors, fonts, strings and shapes from `tokens.json` are exact; sizes come from the capture where the code is unclear.",
        "react-native": "React Native: `rn/styles.json` holds the StyleSheets with exact values; `link.mjs` finds each visible text in the bundle and the styles next to it. Components map almost 1:1 to Luminus (View → View, Text → Text, Image, Pressable → onClick).",
        web: "Cordova/Capacitor: `web/` is the app's HTML/CSS — serve it and run site-clone on it, as for a site.",
        flutter: "Flutter: Dart is compiled to machine code. `tokens.json` has little; fonts and images are in `decoded/assets/flutter_assets/`. Measure the rest on the capture (`ui.json` → `pixels`).",
        dotnet: ".NET/Xamarin: assemblies are IL; layouts may be in `decoded/res/layout` (Android) or embedded XAML. Use the capture for the rest.",
        "webview-shell": "A native shell around a WebView: the screens are the store's site. Capture them with site-clone (the URL from eitri-device `webview_url` or the manifest's hosts).",
        unknown: "Stack not recognized: rely on the capture and on `tokens.json`.",
    }[st.primary]
    return [
        `# App source — ${s.package} ${s.version ?? ""}`,
        "",
        `Authorization level: **${s.level}**. Stack: **${st.primary}** — ${st.frameworks.map((f) => `${f.id} (${f.evidence.slice(0, 2).join(", ")})`).join("; ") || "no framework signature"}.`,
        st.reactNative ? `React Native bundle \`${st.reactNative.bundle}\`${st.reactNative.hermes ? `, Hermes bytecode v${st.reactNative.hermes.bytecodeVersion}` : " (plain JS)"}${st.reactNative.expo ? ", Expo" : ""}.` : "",
        st.eitri ? `Eitri markers: ${st.eitri.join(", ")} — this may already be an Eitri app.` : "",
        "",
        `How to read it: ${guide}`,
        "",
        `Counts: ${JSON.stringify(s.counts)}`,
        `Platform: ${s.platform ? `${s.platform.platform} ${s.platform.account ?? s.platform.shopDomain ?? ""} (${s.platform.evidence.join(", ")})` : "not found in the files read at this level"}.`,
        `Integrations: ${s.integrations.join(", ") || "none recognized"}. Native SDKs: ${s.sdks.join(", ") || "none read (code level)"}.`,
        `App Link hosts: ${s.appLinks.join(", ") || "none"}.`,
        ...(s.notes.length ? ["", "## Notes", "", ...s.notes.map((n) => `- ${n}`)] : []),
        "",
    ]
        .filter((l) => l !== null)
        .join("\n")
}

async function main(args) {
    const [command] = args
    const source = option(args, "--source", "app-source")
    if (command === "stack") {
        let withTypes = false
        try {
            withTypes = allows(readAuthorization(source), "code")
        } catch {}
        return console.log(JSON.stringify(stack(source, { withTypes }).result, null, 2))
    }
    if (command === "extract") return console.log(JSON.stringify(await extract(source, args), null, 2))
    throw new Error("usage: apk.mjs stack --source <dir> | extract --source <dir> [--no-jadx] [--no-hermes]")
}

main(process.argv.slice(2)).catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
})

