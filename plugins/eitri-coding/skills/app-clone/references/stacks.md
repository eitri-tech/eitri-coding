# Android stacks: where the client code is, how to read it

`apk.mjs stack` names the primary stack and lists every framework found, with evidence. Each section below says how
the stack is recognised, what `apk.mjs extract` gives at each level, how to read it, and its pitfalls. A mixed app
(Views + Compose, native + a WebView checkout) has several; each capture says what drew *that* screen
(`capture.json` → `stack`).

| Signature in the APK | Stack |
|---|---|
| `lib/*/libflutter.so`, `assets/flutter_assets/` | `flutter` |
| `assets/index.android.bundle` (Hermes magic `c6 1f bc 03 c1 03 19 1f`, or plain JS) | `react-native` (`expo` when expo modules are present) |
| `assets/public/` + `capacitor.config.json` / `assets/www/` + `cordova.js` | `web` (Capacitor / Cordova) |
| `assemblies/`, `libmonodroid.so` | `dotnet` (Xamarin / MAUI) |
| `META-INF/androidx.compose.ui_ui.version`, `ComposeView` used | `compose` |
| app layouts in `res/layout*`, AndroidX view libraries | `views` |
| few layouts (< 6), WebView used, no Compose | `webview-shell` |

## react-native

**What it is**: React. Screens are JS components, styles are `StyleSheet.create({...})` objects. The nearest to a
site there is: components map to Luminus almost one to one.

**Extract**
- `resources`: `tokens.json` (launcher theme, splash, a few colors), `drawables.json` (`rn/assets.json` lists the
  bundled images named by their JS path, e.g. `src_assets_images_logo.png`), fonts from `assets/fonts`.
- `code`: `code/bundle.decompiled.js` (Hermes, decompiled by hermes-dec) or `code/bundle.js` (plain JS);
  `rn/styles.json` (every StyleSheet: `sheets`, flat `styles`, `named` = name → style, including Hermes
  register-built styles); `rn/screens.json` (navigator screen names, `registerComponent`).

**Read**
- `SOURCES.md` per text: `bundle:<offset>` (the literal is in the component) or `bundle:i18n:<key>` (the text is in a
  translation dictionary; link.mjs found where the key is used). Next to it, `styles`: the named styles used in that
  component's code, with values. `theme.x` values are runtime theme reads: take the color from the capture's pixels
  and put it in the theme as `x`.
- Open the snippet's offset in the decompiled bundle to see the component tree: `View`/`Text`/`TouchableOpacity`/
  `FlatList`/`Image` calls with their `style` props. Hermes output is register code
  (`r1 = {}; r1['color'] = r2;`), not JSX: read it as "this object has these keys".
- Navigation: `rn/screens.json` names; tab bars are usually `createBottomTabNavigator` — the tab labels and icons
  (often an icon font: `fonts/` + glyph names) are near the screen names.

**Pitfalls**
- A text matched only in a dictionary is not the component: follow the key (link.mjs does).
- Several languages: the dictionary for the device language wins at runtime; the capture shows which one.
- Hermes bytecode newer than hermes-dec supports: no decompile. `code/dex-strings.txt` and the
  capture still work; tell the user.
- Expo: assets under `assets/` with hashed names; `app.json`-like config sometimes in `assets/app.config`.
- 100+ MB decompiled bundles: search, do not read. `rg -n "forgotPassword" code/bundle.decompiled.js`.

## views (XML layouts)

**What it is**: The UI is declared in `res/layout/*.xml`, styled by `res/values/styles.xml` and the theme — the
Android equivalent of HTML + CSS. The best case for exact values.

**Extract**
- `resources`: `layouts/<name>.json` (the tree; each view's `attrs` merged from `style` + `textAppearance` + its
  own, resolved to values, plus `css`), `layouts/index.json` (layout list, which ids each layout declares),
  `menus.json` (toolbar and bottom-nav menus: id, title, icon), `tokens.json` (theme attributes resolved, colors and
  night colors, dimens, app styles, fonts, shapes), `icons/*.svg`, `strings/*.json`.
- `code`: `code/jadx/` (Java/Kotlin, decompiled), `code/app-sources.txt` (the app's own files, libraries
  excluded) — for views built or changed in code, adapters, click handlers and API calls.

**Read**
- `SOURCES.md` per view: `layout:<name>.xml:<line> #<id>` with `css`. Open `layouts/<name>.json` for the whole block
  (a RecyclerView item is its own layout: `item_product.xml`).
- `css` is already in CSS terms: `display:flex; flex-direction:column` for a vertical LinearLayout,
  `font-size:14px` for `14sp`, `background: #fff; border-radius: 8px` from a shape drawable. Translate with
  `android-to-luminus.md`.
- `--src: icons/ic_cart.svg`, `--tint: #E30613`: the image and its tint.
- ConstraintLayout: `constraints` lists the anchors (`start→parent`, `top→title.bottom`); rebuild as flex rows and
  columns that give the same boxes on the capture, not as absolute positioning.

**Pitfalls**
- Release builds shorten paths (`res/-0.xml`): only `apk.mjs` (apktool) restores names — never count layouts in
  the zip.
- Library layouts (`abc_*`, `material_*`, `design_*`, `mtrl_*`, …) are marked `library` and sorted last; a view
  that matches only a library layout is a Material component — use the component mapping instead.
- `?attr/colorPrimary` is resolved through the app theme; a value that stays `?attr/...` is set in code or by a
  theme overlay — take it from the capture.
- R8 renames classes (`defpackage/`, `a.b.c`) but not resources: ids and layout names stay readable.

## compose

**What it is**: Kotlin code builds the UI (`Column`, `Row`, `Text(...)`, `Modifier.padding(16.dp)`). No XML to read.

**Extract**
- `resources`: `tokens.json` (colors, fonts, strings, shapes as resources — Compose apps usually keep them in
  `res/values`), `icons/*.svg`.
- `code`: `code/jadx/`; link.mjs finds the screen's texts through their string ids (`R.string.x` or the numeric id
  from `public.xml`) in the app's sources.

**Read**
- Open the file `SOURCES.md` points at. Decompiled Compose is noisy (`$composer`, `ComposerKt.sourceInformation`,
  `$changed` bitmasks): look for the call names and their arguments — `TextKt.m1234Text(...)` with a
  `TextStyle(fontSize = TextUnitKt.getSp(14))`, `PaddingKt.m400paddingVpY3zN4(modifier, Dp.m5000constructorimpl(16f), …)`.
  The numbers are dp/sp: px in Luminus.
- `MaterialTheme` colors: look for the app's `ColorScheme` (`lightColorScheme(primary = ColorKt.Color(4293919239L))`
  — the long is ARGB: `0xFFE30613`).

**Pitfalls**
- Strings never used in code (dead resources) do not link: pick another text on the screen.
- When the code is unclear, the capture measurements (`ui.json` boxes in dp) are exact enough: Compose does not
  expose views to uiautomator unless they set `testTag`/semantics, so texts and clickables are what you get.

## web (Cordova / Capacitor)

**What it is**: a website packed in the APK. `app-source/web/` holds it.

**Read**: run `site-clone` on it (serve `web/` locally, or read the HTML/CSS directly). JS is copied only at `code`
level. The native shell adds little: status bar color, splash.

## webview-shell (and WebView screens in any app)

**What it is**: a native frame (a toolbar or bottom bar, sometimes) around the store's mobile site.

**Read**: the capture of a WebView screen says so (`webview` share ≥ 0.6). Get the URL (the App Link you opened, or
`chrome://inspect` → `references/device.md`) and use `site-clone` on it at 375 px. Rebuild the native frame
(bottom bar from `bottom-nav/bar.json`, toolbar from its layout) and nothing else natively.

## flutter

**What it is**: Dart compiled ahead of time to `libapp.so`. No readable UI declarations, no view tree beyond what
the semantics layer exposes (texts, buttons).

**Extract**: fonts and images from `decoded/assets/flutter_assets/` (`FontManifest.json` names the families),
strings from `libapp.so` at `code` level (`code/libapp-strings.txt` — endpoints, sometimes texts).

**Read**: the capture is the source. Use `ui.json` (boxes in dp, texts), `pixels` (colors, approximate font sizes,
radius) and the section crops. Mark every value as measured in the handoff.

## dotnet (Xamarin / MAUI)

Android layouts if the app uses them (read as `views`); MAUI/XAML is compiled into assemblies — measure the rest.

## Integrations, in every stack

`endpoints.json` holds:
- `platform`: VTEX (`account`), Wake, Shopify (`shopDomain`) with the evidence string. Same as create-app's
  detect-store on the site; when they disagree, ask.
- `hosts`, `apiPaths`: the backends the app calls (`/api/catalog_system/pub/products/search`,
  `/graphql`, a BFF host). A BFF in front of the platform is common: rebuild against the platform with
  `eitri-shopping`, not against the BFF.
- `integrations`: create-app's catalog (reviews, search, wishlist, payments…) with `support`
  (`rebuild` / `config` / `native` / `none`) — the same list the site flow produces.
- `sdks`: native SDKs (Firebase, AppsFlyer, Braze, OneSignal, Insider, Clarity, Mercado Pago…). They are not
  rebuilt in a mini-app: list them as native gaps (push, analytics, attribution) for the handoff.

At `resources` level only resource strings and text assets are scanned; `code` adds DEX strings, `libapp.so` and the
JS bundle — far more hosts and paths.
