#!/usr/bin/env node
// The Android device side of app-clone, through adb.
//
//   node device.mjs doctor                                  adb, device, size/density, Play Store, Android version
//   node device.mjs install <package> [--wait 600]          open its Play Store page, tap Install, wait until installed
//   node device.mjs normalize [--width 375] | reset          set the density so the screen is 375 dp wide (like the
//                                                           375 px Eitri render) / restore the device
//   node device.mjs info <package>                          version, launcher activity, verified App Link hosts
//   node device.mjs launch <package>
//   node device.mjs open <url> --package <package>          open a site URL in the app (App Links), report whether it did
//   node device.mjs pull <package> --out app-source --level <resources|code> [--authorized-by "<who, where>"]
//                                                           copy the installed APK (base + splits) off the device
//   node device.mjs capture <name> --package <package> [--out app-capture] [--url <url>] [--max-swipes 15]
//                                   [--no-scroll] [--interval 700] [--stack <app stack from apk.mjs stack>]
//                                                           the screen on display (or the URL's), scrolled and stitched
//   node device.mjs shot [--out <png>] | ui [--out <xml>]    one raw screenshot / view-tree dump
//
// --serial <id> picks a device when several are attached.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { basename, join } from "node:path"
import { createAdb, densityFor, parseAppLinks, parseDevices, parsePackageDump, parsePmPath, parseResolved, parseWmDensity, parseWmSize, shq } from "./lib/adb.mjs"
import { makeAuthorization, writeAuthorization } from "./lib/authorization.mjs"
import { captureScreen, settle } from "./lib/capture.mjs"
import { parseUiDump } from "./lib/uiTree.mjs"

const option = (args, name, fallback) => {
    const i = args.indexOf(name)
    return i >= 0 ? args[i + 1] : fallback
}
const print = (value) => console.log(JSON.stringify(value, null, 2))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const STATE = join(process.env.XDG_CACHE_HOME ?? join(process.env.HOME ?? ".", ".cache"), "eitri-app-clone", "device-state.json")

function installed(adb, pkg) {
    return parsePmPath(adb.shell(`pm path ${shq(pkg)}`)).length > 0
}

async function main(args) {
    const [command, value] = args
    const adb = createAdb({ serial: option(args, "--serial") })
    switch (command) {
        case "doctor": {
            let devices
            try {
                devices = parseDevices(adb.run(["devices", "-l"]))
            } catch {
                throw new Error("adb is not installed or not on PATH. Install Android platform-tools (references/device.md → Setup).")
            }
            const ready = devices.filter((d) => d.state === "device")
            if (!ready.length) return print({ ok: false, devices, fix: "No device ready: start an emulator (Google Play image) or plug a phone with USB debugging on, and accept the RSA prompt." })
            if (ready.length > 1 && !adb.serial) return print({ ok: false, devices, fix: "Several devices: pass --serial <id>." })
            const prop = (p) => adb.shell(`getprop ${p}`).trim()
            const size = parseWmSize(adb.shell("wm size"))
            const density = parseWmDensity(adb.shell("wm density"))
            const playStore = installed(adb, "com.android.vending")
            const current = size.current
            return print({
                ok: true,
                device: { serial: adb.serial ?? ready[0].serial, model: prop("ro.product.model"), android: prop("ro.build.version.release"), sdk: Number(prop("ro.build.version.sdk")), abi: prop("ro.product.cpu.abi"), emulator: prop("ro.kernel.qemu") === "1" || /^emulator-/.test(ready[0].serial) },
                size,
                density,
                dpWidth: current && density.current ? Math.round((current.width * 160) / density.current) : null,
                playStore,
                ...(playStore ? {} : { fix: "No Play Store on this device: use an emulator with a Google Play system image (references/device.md)." }),
            })
        }
        case "install": {
            if (!value) throw new Error("usage: install <package>")
            if (installed(adb, value)) return print({ package: value, installed: true, already: true, ...parsePackageDump(adb.shell(`dumpsys package ${shq(value)}`)) })
            adb.shell(`am start -a android.intent.action.VIEW -d ${shq(`market://details?id=${value}`)} -p com.android.vending`)
            await sleep(4000)
            // Tap the Install button when it is on screen (the account must already be signed in to Play).
            const nodes = parseUiDump(adb.uiDump()).nodes
            const button = nodes.find((n) => /^(Instalar|Install|Atualizar|Update)$/i.test(n.text || n.desc) && n.box) ?? nodes.find((n) => n.clickable && nodes.some((m) => /^(Instalar|Install)$/i.test(m.text) && m.parent === n.path))
            if (button) adb.tap(button.box.x + button.box.w / 2, button.box.y + button.box.h / 2)
            const wait = Number(option(args, "--wait", 600)) * 1000
            const start = Date.now()
            while (Date.now() - start < wait) {
                if (installed(adb, value)) return print({ package: value, installed: true, ...parsePackageDump(adb.shell(`dumpsys package ${shq(value)}`)) })
                await sleep(5000)
            }
            return print({ package: value, installed: false, tapped: Boolean(button), fix: "Not installed in time: finish the install on the device (sign in to Google Play if asked), then run install again." })
        }
        case "normalize": {
            const width = Number(option(args, "--width", 375))
            const size = parseWmSize(adb.shell("wm size"))
            const density = parseWmDensity(adb.shell("wm density"))
            mkdirSync(join(STATE, ".."), { recursive: true })
            const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {}
            const key = adb.serial ?? "default"
            state[key] ??= { density: density.override, size: size.override }
            writeFileSync(STATE, JSON.stringify(state, null, 2))
            const target = densityFor(size.current.width, width)
            adb.shell(`wm density ${target}`)
            return print({ width: size.current.width, density: target, dpWidth: Math.round((size.current.width * 160) / target), restoreWith: "device.mjs reset" })
        }
        case "reset": {
            const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : {}
            const saved = state[adb.serial ?? "default"]
            adb.shell(saved?.density ? `wm density ${saved.density}` : "wm density reset")
            if (saved) {
                delete state[adb.serial ?? "default"]
                writeFileSync(STATE, JSON.stringify(state, null, 2))
            }
            return print({ density: parseWmDensity(adb.shell("wm density")) })
        }
        case "info": {
            if (!value) throw new Error("usage: info <package>")
            if (!installed(adb, value)) throw new Error(`${value} is not installed: device.mjs install ${value}`)
            const launcher = parseResolved(adb.shell(`cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER ${shq(value)}`))
            let appLinks = {}
            try {
                appLinks = parseAppLinks(adb.shell(`pm get-app-links ${shq(value)}`))
            } catch {}
            return print({ package: value, ...parsePackageDump(adb.shell(`dumpsys package ${shq(value)}`)), launcher, appLinks, apks: parsePmPath(adb.shell(`pm path ${shq(value)}`)).map((p) => basename(p)) })
        }
        case "launch": {
            if (!value) throw new Error("usage: launch <package>")
            adb.shell(`monkey -p ${shq(value)} -c android.intent.category.LAUNCHER 1`)
            await settle(adb)
            return print({ launched: value })
        }
        case "open": {
            const pkg = option(args, "--package")
            if (!value || !pkg) throw new Error("usage: open <url> --package <package>")
            const resolved = parseResolved(adb.shell(`cmd package resolve-activity --brief -a android.intent.action.VIEW -d ${shq(value)} ${shq(pkg)}`))
            adb.shell(`am start -W -a android.intent.action.VIEW -d ${shq(value)} -p ${shq(pkg)}`)
            await settle(adb)
            const front = /mCurrentFocus=Window\{[^ ]+ [^ ]+ ([^/}\s]+)/.exec(adb.shell("dumpsys window | grep mCurrentFocus"))?.[1] ?? null
            return print({ url: value, handledBy: resolved, opened: front === pkg, foreground: front, ...(front === pkg ? {} : { fix: "The app does not open this URL (no App Link for it): navigate to the screen by hand (eitri-device android.py tap_text / scroll_and_tap), then capture without --url." }) })
        }
        case "pull": {
            const out = option(args, "--out", "app-source")
            if (!value) throw new Error("usage: pull <package> --out <dir> --level <resources|code> [--authorized-by …]")
            const auth = makeAuthorization({ level: option(args, "--level"), authorizedBy: option(args, "--authorized-by"), packageName: value })
            if (auth.level === "visual") throw new Error("--level visual never pulls the APK: capture the screens only.")
            const paths = parsePmPath(adb.shell(`pm path ${shq(value)}`))
            if (!paths.length) throw new Error(`${value} is not installed: device.mjs install ${value}`)
            mkdirSync(join(out, "apk"), { recursive: true })
            const files = []
            for (const p of paths) {
                const local = join(out, "apk", basename(p))
                adb.pull(p, local)
                files.push(local)
            }
            writeAuthorization(out, auth)
            const meta = { package: value, ...parsePackageDump(adb.shell(`dumpsys package ${shq(value)}`)), files }
            writeFileSync(join(out, "apk", "pulled.json"), JSON.stringify(meta, null, 2) + "\n")
            return print({ ...meta, authorization: auth, next: `node apk.mjs stack --source ${out}` })
        }
        case "capture": {
            const pkg = option(args, "--package")
            if (!value || !pkg) throw new Error("usage: capture <name> --package <package> [--out app-capture] [--url <url>]")
            const url = option(args, "--url")
            if (url) adb.shell(`am start -W -a android.intent.action.VIEW -d ${shq(url)} -p ${shq(pkg)}`)
            const summary = await captureScreen(adb, {
                name: value,
                out: option(args, "--out", "app-capture"),
                packageName: pkg,
                appStack: option(args, "--stack") ?? null,
                maxSwipes: Number(option(args, "--max-swipes", 15)),
                scroll: !args.includes("--no-scroll"),
                interval: Number(option(args, "--interval", 700)),
            })
            if (url) summary.url = url
            return print(summary)
        }
        case "shot": {
            const out = option(args, "--out", "screen.png")
            writeFileSync(out, adb.screencap())
            return print({ screenshot: out })
        }
        case "ui": {
            const out = option(args, "--out", "ui.xml")
            writeFileSync(out, adb.uiDump())
            return print({ ui: out })
        }
        default:
            throw new Error("usage: device.mjs doctor | install <pkg> | normalize | reset | info <pkg> | launch <pkg> | open <url> --package <pkg> | pull <pkg> --out <dir> --level <resources|code> | capture <name> --package <pkg> | shot | ui")
    }
}

main(process.argv.slice(2)).catch((err) => {
    console.error(err instanceof Error ? err.message : err)
    process.exit(1)
})
