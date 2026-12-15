---
name: app-clone
description: Read an existing Android app the way site-clone reads a website — its client code, design system, layouts, styles, texts, icons, backend and integrations — plus a full scrolled capture of each screen from an emulator or phone, and rebuild it 1:1 in Eitri. Use whenever the user wants to clone, replicate, port or "recreate this app", gives a Google Play app name or link or an Android package (br.com.loja), asks to read an app's code/APK, or create-app runs from an app instead of a site. Finds the app on Google Play, detects its stack (React Native/Hermes, Views/XML, Jetpack Compose, Flutter, Cordova/Capacitor, WebView shell), extracts what that stack allows, ties every view on screen to the file that declares it, and measures the rest.
---

# app-clone

Turn an installed Android app into two bundles and a map between them, then rebuild it screen by screen.
It is site-clone for apps: **the APK is the app's HTML/CSS/JS, the device capture is its rendered page.**
To create a whole new Eitri app from it (Console, template, theme), `create-app` drives this skill (its
*From an Android app* section). Rebuilding into the current project: this skill alone.

| Bundle | Made by | Holds |
|---|---|---|
| `app-source/` | `device.mjs pull` + `apk.mjs extract` | stack, theme/tokens, layouts with css, menus, icons (SVG), fonts, strings per language, endpoints/platform/integrations, and at `code` level the code (RN bundle, Hermes decompiled, jadx sources) |
| `app-capture/<screen>/` | `device.mjs capture` | the whole scrolled screen stitched into one image, its view tree on that page in dp, sections cut out, measured pixels, the native bottom bar in create-app's `bar.json` format |
| `app-capture/<screen>/SOURCES.md` | `link.mjs` | every view on screen → the layout/code/bundle line that declares it and its exact values |

Scripts live in `${CLAUDE_SKILL_DIR}/scripts/` (Node ≥ 20, no npm install; Java 17+ for apktool/jadx, `uv` or
`pipx` for hermes-dec — `tools.mjs` fetches them pinned by sha256). Device driving beyond capture (taps, typing,
waiting for text) is `eitri-device`'s `android.py`. Run every script with `node`, never by bare path.

## Rules

- **Ask the authorization level first, once, and record it** (`references/authorization.md`). `resources`:
  the app's UI declarations (resources, layouts, menus, styles, fonts, icons, web HTML/CSS). `code`: plus its code
  (RN bundle, Hermes and jadx decompilation, DEX strings) — only with the app owner's written authorization,
  named in `--authorized-by`. A prospect without one is `resources`, never `code`. `visual`: screens only.
- **Never** bypass certificate pinning or root detection, repackage or modify the app, intercept traffic the app
  does not allow, or copy secrets (private keys, admin tokens) into the rebuild. Report a secret you find to the user.
- **Exact beats measured beats guessed.** A value in `SOURCES.md`/`tokens.json` (the layout's 14sp, the
  StyleSheet's `#E30613`) is the value. The capture's `pixels` (`fontSizeApprox`, sampled colors) fill only what
  no source declares — and are marked approximate. Never eyeball a value a source holds.
- **One device setup, always undone.** `device.mjs normalize` makes the screen 375 dp wide, the width the Eitri
  render uses (1 dp = 1 CSS px in a WebView). `device.mjs reset` at the end, even after a failure.
- **Capture whole screens with `device.mjs capture`**, never with single screenshots: it scrolls, stitches,
  cuts sections and maps every view onto the page — what the compare tools and `link.mjs` read.
- **Only the app's own brand**, as in site-clone: this rebuilds that store's app for that store.

## Workflow

### 1. Find the app

```bash
node ${CLAUDE_SKILL_DIR}/scripts/playstore.mjs search "<app or store name>"            # candidates
node ${CLAUDE_SKILL_DIR}/scripts/playstore.mjs details <package> --out app-capture/playstore.json --icon app-capture/icon-512.png
```

Confirm the package with the user when the first candidate is not obviously the store's (same developer, same
name). `storeUrl` is the store's site (create-app detects the platform on it); `storeHostFrom: "privacy"` is only a
hint (often a group or legal domain): ask for the site. The listing's icon is 512 px — the Console icon.

### 2. Device

```bash
node ${CLAUDE_SKILL_DIR}/scripts/device.mjs doctor          # adb, device, Play Store, size/density
node ${CLAUDE_SKILL_DIR}/scripts/device.mjs install <package>
node ${CLAUDE_SKILL_DIR}/scripts/device.mjs normalize       # 375 dp wide; `reset` restores it
node ${CLAUDE_SKILL_DIR}/scripts/device.mjs info <package>  # version, launcher, verified App Link hosts
```

No device or no adb: `references/device.md` → Setup (an emulator with a **Google Play** system image; the user signs
in to Play once). Several devices: `--serial`.

### 3. Pull and identify the stack

```bash
node ${CLAUDE_SKILL_DIR}/scripts/device.mjs pull <package> --out app-source --level <resources|code> [--authorized-by "<who, where>"]
node ${CLAUDE_SKILL_DIR}/scripts/apk.mjs stack --source app-source
```

The stack decides where the client code is and what the rebuild trusts — read its row, then its section in
`references/stacks.md`:

| Stack | The "HTML/CSS" of a screen | Exact values from | Measure on the capture |
|---|---|---|---|
| `react-native` | the JS bundle (Hermes → decompiled), components ≈ Luminus | `rn/styles.json` + `SOURCES.md` (named styles, theme refs) | theme values the code reads at runtime (`theme.buttonBg`) |
| `views` | `layouts/*.json` (XML layouts, styles merged, css) + `menus.json` | `SOURCES.md`, `tokens.json` | API content, programmatic views (`code/jadx`) |
| `compose` | Kotlin in `code/jadx` (code level; `SOURCES.md` finds it by string id) | `tokens.json` colors/fonts/shapes/strings | sizes and spacing when the decompiled code is unclear |
| `web` | `app-source/web/` — HTML/CSS/JS | site-clone on it | — |
| `webview-shell` / a `webview` screen | the store's site | site-clone on the URL | the native bar around it |
| `flutter` | none readable (AOT) | `decoded/assets/flutter_assets` fonts, images | everything else: `ui.json` → `pixels`, section crops |
| `dotnet` | XAML/Android layouts if any | `tokens.json` | the rest |

Mixed apps are normal (Views + Compose, native + a WebView checkout): each capture says what drew *that* screen
(`capture.json` → `stack`).

### 4. Extract

```bash
node ${CLAUDE_SKILL_DIR}/scripts/apk.mjs extract --source app-source   # --no-jadx / --no-hermes to skip the slow decompilers
```

Read `app-source/README.md` (what was found, how to read this stack), then `tokens.json` → `theme` (brand colors,
fonts, shape) and `endpoints.json` (platform + account, API paths, `integrations` in create-app's catalog,
native `sdks`). Hermes decompilation of a large app takes minutes; a bytecode version hermes-dec does not know
is a note, not a failure — the capture and string tables still work.

### 5. Capture each screen

Screens: home, a listing (category/search), a product (PDP, with size/color options), cart, login, the menu or
categories, plus any screen the user names. For each:

1. **Open it.** A site URL the app handles opens the same page (App Links — `info` lists the hosts):
   `device.mjs open <https://store/page> --package <pkg>`. Otherwise navigate with `eitri-device`
   (`android.py tap_text "Masculino"`, `scroll_and_tap`, `type`), and dismiss onboarding, cookie, permission
   and rating dialogs first — a capture of a popup is not a capture of the screen.
2. **Capture it.**
   ```bash
   node ${CLAUDE_SKILL_DIR}/scripts/device.mjs capture <screen> --package <pkg> --out app-capture --stack <primary from stack.json>
   ```
   Read `app-capture/<screen>/README.md` and its warnings: `FLAG_SECURE` (screenshots blocked — the tree is
   still there; look comes from sources or the site), a WebView screen (capture its URL with site-clone),
   a seam (`gaps`: re-run with `--interval 1200`), more to scroll (`--max-swipes`).
3. **Link it.**
   ```bash
   node ${CLAUDE_SKILL_DIR}/scripts/link.mjs --capture app-capture/<screen> --source app-source
   ```
   `SOURCES.md` lists, section by section, each view → its source with exact values, beside what its pixels
   measured. Views with "no source" are API data (product names, prices, banners) or code not read at this level.

### 6. Rebuild in Eitri

Load `eitri-specialist` and `eitri-luminus` first; the project's own rules win. Per screen, in this order:

1. `SOURCES.md` and the section crops (`sections/NN.png`) — structure and exact values.
2. The declaration behind each block: `layouts/<name>.json` (`css` per view), the RN snippet and its named styles,
   the jadx file. Translate with `references/android-to-luminus.md` (containers, Material/RN components, units,
   the value → class table). A color used in more than one place becomes a theme color first.
3. Icons: `icons/<name>.svg` (the app's own vectors) — the bottom bar's tabs come with `menus.json` icons and
   `bottom-nav/bar.json` (create-app's bottom-bar format). Fonts: the families in `tokens.json` → `fonts` (a
   downloadable font names its Google family). The rebuild loads them from an https host — Google, or the store
   site's own files; `fonts/` holds the app's files to identify and compare them, not to serve them.
4. Integrations: each `endpoints.json` → `integrations` entry with `support: rebuild` is rebuilt with `Eitri.http`
   from the endpoints and ids the code holds (ids in remote config, never hardcoded); `sdks` are native — a gap.
5. Compare: render the Eitri screen with `eitri-device`'s `browser-preview.mjs … --compare app-capture/<screen>/screenshots/375-fullpage.png`
   and fix what the tiles show, at most two rounds, as site-clone does. Remaining differences go to the handoff.

### 7. Finish

`device.mjs reset`. Report per screen: built from sources / from measurements / gaps (secure screens, Flutter
parts, native SDKs, API-only content) and the authorization level used.

## Common mistakes

| Mistake | Instead |
|---|---|
| Reading values off screenshots when the stack has sources | `link.mjs`; pixels only where `SOURCES.md` says "no source" |
| A text found only in an i18n dictionary taken as "the component" | `link.mjs` follows the key to the component (`bundle:i18n:<key>`) |
| Bottom-bar labels and icons redrawn by hand | `menus.json` + `icons/*.svg`, `bottom-nav/bar.json` |
| `jadx`/Hermes on a prospect's app, "just to look" | `--level resources`; code needs `--authorized-by` |
| Counting `res/layout` in the zip (release builds shorten paths to `res/-0.xml`) | `apk.mjs` recounts after apktool names them |
| Leaving the phone at the 375 dp density | `device.mjs reset` |
| A WebView screen rebuilt from its pixels | site-clone on its URL |
