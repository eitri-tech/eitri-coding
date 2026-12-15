// How far into an app's files a run may go, recorded once with the APK and enforced by every step that
// reads it (references/authorization.md):
//
//   visual     the device only: screenshots and the view tree. No APK leaves the phone.
//   resources  the APK's UI declarations: resources, layouts, styles, fonts, icons, images, web HTML/CSS
//              and text assets. What a designer could hand over. No code.
//   code       resources + the code: DEX strings and class names, the React Native bundle (Hermes
//              decompiled), jadx-decompiled Java/Kotlin, web JS, native-library strings. Only with the app
//              owner's written authorization, named in `authorizedBy`.
//
// No level bypasses a protection: no certificate-pinning or root-detection bypass, no repackaging, no
// traffic interception the app does not allow.
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"

export const LEVELS = ["visual", "resources", "code"]
export const FILE = "authorization.json"

export function makeAuthorization({ level, authorizedBy, packageName, now = new Date() }) {
    if (!LEVELS.includes(level)) throw new Error(`--level must be one of ${LEVELS.join(", ")}`)
    if (level === "code" && !String(authorizedBy ?? "").trim())
        throw new Error('--level code needs --authorized-by "<who authorized it, and where: contract, e-mail, ticket>". Without the app owner\'s written authorization use --level resources.')
    return { package: packageName, level, authorizedBy: authorizedBy?.trim() || null, recordedAt: now.toISOString() }
}

export function readAuthorization(dir) {
    const file = join(dir, FILE)
    if (!existsSync(file)) throw new Error(`${file} is missing: pull the APK with device.mjs pull --level <resources|code> first.`)
    return JSON.parse(readFileSync(file, "utf8"))
}

export function writeAuthorization(dir, auth) {
    writeFileSync(join(dir, FILE), JSON.stringify(auth, null, 2) + "\n")
}

export const allows = (auth, level) => LEVELS.indexOf(auth.level) >= LEVELS.indexOf(level)
