# Authorization levels

A site publishes its HTML, CSS and JS to every visitor: reading it is what a browser does. An app ships compiled,
and reading its code is reverse engineering, which app terms of use and copyright usually restrict. So app-clone
asks once how far it may go, records the answer beside the APK (`app-source/authorization.json`), and every
script that reads the APK enforces it.

| Level | What may be read | When |
|---|---|---|
| `visual` | The device only: screenshots and the view tree (`uiautomator`). The APK stays on the phone. | The user does not want the APK pulled, or the source is unknown |
| `resources` | The APK's UI declarations: `res/` (layouts, styles, colors, dimens, menus, strings, shapes, vector icons), fonts, images, Cordova/Capacitor HTML and CSS, text assets. What a designer could hand over. **No code.** | Default for a prospect, and for any app whose owner has not authorized more |
| `code` | `resources`, plus the code: DEX strings and class names, the React Native bundle (Hermes decompiled), jadx-decompiled Java/Kotlin, web JS, native-library strings | **Only** with the app owner's written authorization (contract, e-mail, ticket), named in `--authorized-by` |

## Asking

Ask once, before `device.mjs pull`, in these words or close to them:

> To rebuild the app, I can read (1) only its screens, (2) also its resources (colors, fonts, icons, layouts,
> texts), or (3) also its code. Reading the code needs written authorization from the app's owner. Who owns this
> app and what is authorized?

- The owner is an Eitri customer and has authorized it in writing: `--level code --authorized-by "<company>, <document or e-mail, date>"`.
  Better still, ask the customer for the debug APK or the repository: full fidelity, no reverse engineering.
- A prospect, or no written authorization: `--level resources`. Never `code` "just to look".
- The user declines the APK: `visual`. Skip `pull`/`extract`; capture and measure.

The level can go down at any time and up only with a new authorization (a new `pull` records it).

## Never, at any level

- Bypass certificate pinning, root or emulator detection, or Play Integrity.
- Repackage, re-sign or modify the app, or install it from anywhere but Google Play (or the owner's own build).
- Intercept traffic the app does not allow (no mitmproxy with a patched trust store, no Frida).
- Copy secrets into the rebuild: private keys, admin or app tokens, signing material. A secret found in the
  APK is reported to the user, not used. Public identifiers (a VTEX account name, a Shopify storefront domain)
  are not secrets.
- Copy code. Code is read to learn structure and values; the rebuild is written fresh in Luminus.
- Rebuild a brand other than the app's own store, for that store.

## In the handoff

State the level, who authorized it and where (`authorization.json`), and what that level left out (for
`resources`: programmatic views, API calls, anything only the code holds).
