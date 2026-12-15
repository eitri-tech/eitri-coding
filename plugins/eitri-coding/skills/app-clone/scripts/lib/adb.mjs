// adb, with an injectable runner (tests drive a fake device) and parsers for what the shell prints.
import { execFileSync } from "node:child_process"

export function defaultRunner(args, { binary = false, timeout = 120_000 } = {}) {
    return execFileSync("adb", args, { encoding: binary ? "buffer" : "utf8", maxBuffer: 512 * 1024 * 1024, timeout, stdio: ["ignore", "pipe", "pipe"] })
}

/** Quote one argument for `adb shell` (the device's sh parses the line again). */
export const shq = (value) => (/^[\w@%+=:,./-]+$/.test(String(value)) ? String(value) : `'${String(value).replace(/'/g, `'\\''`)}'`)

export function createAdb({ serial, run = defaultRunner } = {}) {
    const base = serial ? ["-s", serial] : []
    const adb = {
        serial,
        run: (args, opts) => run([...base, ...args], opts),
        shell: (command, opts) => String(run([...base, "shell", command], opts)),
        execOut: (command, opts) => run([...base, "exec-out", command], { ...opts, binary: true }),
        pull: (remote, local) => run([...base, "pull", remote, local]),
        screencap: () => run([...base, "exec-out", "screencap -p"], { binary: true }),
        uiDump: () => {
            // dump to a file, then cat it: `uiautomator dump /dev/tty` mixes in a status line on some versions.
            const out = String(run([...base, "shell", "uiautomator dump /sdcard/app-clone-ui.xml >/dev/null && cat /sdcard/app-clone-ui.xml"]))
            const start = out.indexOf("<?xml")
            return start >= 0 ? out.slice(start) : out
        },
        swipe: (x1, y1, x2, y2, ms = 800) => run([...base, "shell", `input swipe ${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)} ${ms}`]),
        tap: (x, y) => run([...base, "shell", `input tap ${Math.round(x)} ${Math.round(y)}`]),
        key: (code) => run([...base, "shell", `input keyevent ${code}`]),
    }
    return adb
}

export function parseDevices(text) {
    return String(text)
        .split("\n")
        .slice(1)
        .map((l) => l.trim())
        .filter(Boolean)
        .map((l) => {
            const [serial, state, ...rest] = l.split(/\s+/)
            const props = Object.fromEntries(rest.filter((p) => p.includes(":")).map((p) => p.split(":")))
            return { serial, state, ...props }
        })
}

export function parseWmSize(text) {
    const physical = /Physical size:\s*(\d+)x(\d+)/.exec(text)
    const override = /Override size:\s*(\d+)x(\d+)/.exec(text)
    const pick = (m) => m && { width: Number(m[1]), height: Number(m[2]) }
    return { physical: pick(physical), override: pick(override), current: pick(override ?? physical) }
}

export function parseWmDensity(text) {
    const physical = Number(/Physical density:\s*(\d+)/.exec(text)?.[1]) || null
    const override = Number(/Override density:\s*(\d+)/.exec(text)?.[1]) || null
    return { physical, override, current: override ?? physical }
}

/** The density that makes the screen `targetDp` wide: px × 160 / density = dp. */
export const densityFor = (widthPx, targetDp = 375) => Math.round((widthPx * 160) / targetDp)

export const parsePmPath = (text) =>
    String(text)
        .split("\n")
        .map((l) => l.trim())
        .filter((l) => l.startsWith("package:"))
        .map((l) => l.slice(8))

export function parsePackageDump(text) {
    return {
        versionName: /versionName=(\S+)/.exec(text)?.[1] ?? null,
        versionCode: /versionCode=(\d+)/.exec(text)?.[1] ?? null,
        targetSdk: /targetSdk=(\d+)/.exec(text)?.[1] ?? null,
        firstInstall: /firstInstallTime=([^\n]+)/.exec(text)?.[1]?.trim() ?? null,
    }
}

/** `pm get-app-links <pkg>` → { host: state } (verified hosts open in the app without a chooser). */
export function parseAppLinks(text) {
    const out = {}
    let inState = false
    for (const line of String(text).split("\n")) {
        if (/Domain verification state:/.test(line)) {
            inState = true
            continue
        }
        if (inState) {
            const m = /^\s+([a-z0-9*.-]+):\s*(\S+)\s*$/i.exec(line)
            if (m) out[m[1]] = m[2]
            else if (line.trim() && !/^\s/.test(line)) inState = false
        }
    }
    return out
}

/** System bar frames from `dumpsys window` (InsetsSource lines), in px. */
export function parseInsets(text) {
    const frame = (type) => {
        const m = new RegExp(`type=${type}[^\\n]*?frame=\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]`).exec(text)
        return m ? { x: +m[1], y: +m[2], w: m[3] - m[1], h: m[4] - m[2] } : null
    }
    return { statusBar: frame("statusBars"), navigationBar: frame("navigationBars") }
}

/** Last line of `cmd package resolve-activity --brief`: "pkg/activity", or null when nothing resolves. */
export function parseResolved(text) {
    const line = String(text).trim().split("\n").pop()?.trim()
    return line && line.includes("/") ? line : null
}

/** Is a screenshot (nearly) all black? FLAG_SECURE screens capture as black. */
export function isBlank(image) {
    let dark = 0
    const total = image.width * image.height
    for (let p = 0; p < image.data.length; p += 16) if (image.data[p] < 8 && image.data[p + 1] < 8 && image.data[p + 2] < 8) dark++
    return dark / (total / 4) > 0.98
}
