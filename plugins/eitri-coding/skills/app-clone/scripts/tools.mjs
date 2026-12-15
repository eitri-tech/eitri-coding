#!/usr/bin/env node
// The decoders app-clone runs, fetched on first use into ~/.cache/eitri-app-clone and checked against pinned
// sha256 sums. Java 17+ runs apktool and jadx; hermes-dec (Python) runs through uv or pipx.
//
//   node tools.mjs check            what is installed and what is missing
//   node tools.mjs ensure <name>    download/verify one (apktool | jadx | hermes-dec)
import { execFileSync, spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { openZip } from "./lib/zip.mjs"

export const CACHE = join(process.env.XDG_CACHE_HOME ?? join(process.env.HOME ?? ".", ".cache"), "eitri-app-clone")

export const TOOLS = {
    apktool: {
        version: "3.0.3",
        url: "https://github.com/iBotPeaches/Apktool/releases/download/v3.0.3/apktool_3.0.3.jar",
        sha256: "dbf930b076c6b9be08d57c449cacefc3bdd6b71ebd59b3066fc0e1f5b14f9423",
        file: "apktool_3.0.3.jar",
    },
    jadx: {
        version: "1.5.7",
        url: "https://github.com/skylot/jadx/releases/download/v1.5.7/jadx-1.5.7.zip",
        sha256: "1755e4242ade71a077438723689f404079592ec7764a3a0572f98fef94ebcbf3",
        file: "jadx-1.5.7.zip",
        dir: "jadx-1.5.7",
    },
    "hermes-dec": { version: "0.1.8" },
}

const which = (cmd) => {
    try {
        execFileSync("sh", ["-c", `command -v ${cmd}`], { stdio: ["ignore", "pipe", "ignore"] })
        return true
    } catch {
        return false
    }
}

export function javaVersion() {
    // `java -version` prints to stderr.
    const res = spawnSync("java", ["-version"], { encoding: "utf8" })
    if (res.error) return null
    return Number(/version "(\d+)/.exec(`${res.stderr}${res.stdout}`)?.[1]) || null
}

async function download(url, file, sha256) {
    const res = await fetch(url, { signal: AbortSignal.timeout(300_000) })
    if (!res.ok) throw new Error(`${url} answered ${res.status}`)
    const buf = Buffer.from(await res.arrayBuffer())
    const sum = createHash("sha256").update(buf).digest("hex")
    if (sum !== sha256) throw new Error(`${url}: sha256 ${sum} does not match the pinned ${sha256} — not using it`)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, buf)
}

function verify(file, sha256) {
    return existsSync(file) && createHash("sha256").update(readFileSync(file)).digest("hex") === sha256
}

/** @returns {{ cmd: string, args: string[] }} the command prefix that runs the tool */
export async function ensure(name) {
    const tool = TOOLS[name]
    if (!tool) throw new Error(`unknown tool ${name}`)
    if (name === "apktool" || name === "jadx") {
        const java = javaVersion()
        if (!java || java < 17) throw new Error(`${name} needs Java 17+ (found ${java ?? "none"}): install a JDK (e.g. sudo apt install openjdk-21-jre-headless).`)
    }
    if (name === "apktool") {
        const jar = join(CACHE, tool.file)
        if (!verify(jar, tool.sha256)) await download(tool.url, jar, tool.sha256)
        return { cmd: "java", args: ["-jar", jar] }
    }
    if (name === "jadx") {
        const zipFile = join(CACHE, tool.file)
        const bin = join(CACHE, tool.dir, "bin", "jadx")
        if (!existsSync(bin)) {
            if (!verify(zipFile, tool.sha256)) await download(tool.url, zipFile, tool.sha256)
            const zip = openZip(readFileSync(zipFile))
            for (const entry of zip.entries) {
                if (entry.name.endsWith("/")) continue
                const target = join(CACHE, tool.dir, entry.name)
                if (!target.startsWith(join(CACHE, tool.dir))) continue // no path traversal from the archive
                mkdirSync(dirname(target), { recursive: true })
                writeFileSync(target, zip.read(entry))
            }
            chmodSync(bin, 0o755)
        }
        return { cmd: bin, args: [] }
    }
    // hermes-dec: a pinned version through uv (uvx) or pipx, nothing installed globally.
    if (which("uv")) return { cmd: "uv", args: ["tool", "run", "--from", `hermes-dec==${tool.version}`, "hbc-decompiler"] }
    if (which("pipx")) return { cmd: "pipx", args: ["run", "--spec", `hermes-dec==${tool.version}`, "hbc-decompiler"] }
    throw new Error("hermes-dec needs uv or pipx (pip install --user pipx, or https://docs.astral.sh/uv/).")
}

export function check() {
    return {
        java: javaVersion(),
        apktool: verify(join(CACHE, TOOLS.apktool.file), TOOLS.apktool.sha256),
        jadx: existsSync(join(CACHE, TOOLS.jadx.dir, "bin", "jadx")),
        hermesDec: which("uv") ? "uv" : which("pipx") ? "pipx" : null,
        adb: which("adb"),
        cache: CACHE,
    }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const [command, name] = process.argv.slice(2)
    const run = async () => {
        if (command === "check") return console.log(JSON.stringify(check(), null, 2))
        if (command === "ensure" && name) return console.log(JSON.stringify(await ensure(name), null, 2))
        throw new Error("usage: tools.mjs check | ensure <apktool|jadx|hermes-dec>")
    }
    run().catch((err) => {
        console.error(err instanceof Error ? err.message : err)
        process.exit(1)
    })
}
