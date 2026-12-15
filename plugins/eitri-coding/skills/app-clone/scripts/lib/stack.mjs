// Which technology draws the app — the first question, because it decides where its "client code" is and
// how faithfully it can be read (references/stacks.md):
//
//   web           Cordova / Capacitor / Ionic: the app's HTML/CSS/JS sits in assets/ — clone it like a site
//   react-native  assets/index.android.bundle: JS (or Hermes bytecode) with components and StyleSheets
//   views         Android XML layouts + styles/colors/dimens: the layout files are the markup
//   compose       Jetpack Compose: UI in Kotlin code; resources still give colors, fonts, strings
//   flutter       Dart compiled to machine code: assets and fonts only, the rest is measured on screen
//   dotnet        Xamarin / .NET MAUI: assemblies (IL) — layouts may be readable XAML resources
//   webview-shell a native shell around one WebView pointing at the store's site (confirmed on screen)
//
// Apps mix them (Views + Compose, native + a WebView checkout), so every framework found is reported with
// its evidence; `primary` is the one that draws most screens. Per screen, screenStack() reads the
// uiautomator tree, which says which framework drew what is on the screen right now.

const HERMES_MAGIC = Buffer.from([0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f])

export function hermesInfo(buf) {
    if (!buf || buf.length < 12 || !buf.subarray(0, 8).equals(HERMES_MAGIC)) return null
    return { bytecodeVersion: buf.readUInt32LE(8) }
}

/**
 * @param names   every entry name across the APK and its splits
 * @param read    (name) => Buffer|null, for the few entries whose content matters (the RN bundle head)
 * @param types   class names from the DEX type tables (optional; dex.mjs)
 */
export function detectStack({ names, read = () => null, types = [], decodedLayouts = null }) {
    const has = (re) => names.filter((n) => re.test(n))
    const frameworks = []
    const add = (id, evidence, weight) => evidence.length && frameworks.push({ id, weight, evidence: evidence.slice(0, 5) })
    const typeHas = (re) => types.filter((t) => re.test(t)).slice(0, 3)

    const flutter = [...has(/^lib\/[^/]+\/libflutter\.so$/), ...has(/^assets\/flutter_assets\/(AssetManifest|FontManifest)/)]
    add("flutter", flutter, 100)

    const bundle = names.find((n) => /^assets\/index\.android\.bundle$/.test(n)) ?? names.find((n) => /^assets\/[^/]+\.(android\.)?bundle$/.test(n))
    const rn = [...(bundle ? [bundle] : []), ...has(/^lib\/[^/]+\/lib(reactnativejni|reactnative|hermes|jsi|react_nativemodule_core)\.so$/)]
    add("react-native", rn, 90)
    const hermes = bundle ? hermesInfo(read(bundle)?.subarray(0, 16)) : null
    const expo = has(/^(assets\/(app\.manifest|app\.config|expo-)|lib\/[^/]+\/libexpo)/)

    const capacitor = has(/^assets\/(capacitor\.config\.json|capacitor\.plugins\.json|public\/index\.html)$/)
    const cordova = has(/^assets\/www\/(index\.html|cordova\.js)$/)
    add("web", [...capacitor, ...cordova], 80)
    const webRoot = capacitor.some((n) => n.startsWith("assets/public/")) ? "assets/public" : cordova.length ? "assets/www" : null

    add("dotnet", has(/^(assemblies\/|lib\/[^/]+\/lib(monodroid|monosgen-2\.0|xamarin-app)\.so$)/), 70)

    const compose = [...has(/^META-INF\/androidx\.compose\.(ui_ui|material3_material3|material_material)\.version$/), ...typeHas(/^Landroidx\/compose\/ui\/platform\/ComposeView;$/)]
    // Release builds often shorten resource paths (res/-0.xml): only resources.arsc knows which file is a layout,
    // so the count comes from apktool's output (decodedLayouts) when there is one.
    const obfuscatedResources = names.some((n) => /^res\/[^/]+\.(xml|png|webp)$/.test(n))
    const ownLayouts = (decodedLayouts ?? has(/^res\/layout[^/]*\/[^/]+\.xml$/)).filter((n) => !/(^|\/)(abc_|mtrl_|design_|material_|m3_|notification_|select_dialog|support_simple|custom_dialog|browser_actions|exo_|com_facebook|fragment_|preference_|leak_canary)/.test(n))
    const layoutsKnown = decodedLayouts !== null || !obfuscatedResources
    const viewLibs = has(/^META-INF\/(androidx\.appcompat_appcompat|com\.google\.android\.material_material|androidx\.recyclerview_recyclerview|androidx\.constraintlayout_constraintlayout)\.version$/)
    add("compose", compose, ownLayouts.length < 15 ? 60 : 40)
    add("views", [...(ownLayouts.length ? [`${ownLayouts.length} app layouts`, ...ownLayouts.slice(0, 2)] : []), ...viewLibs.slice(0, 2)], ownLayouts.length >= 15 || (!layoutsKnown && viewLibs.length) ? 50 : 20)

    const webviewUse = typeHas(/^Landroid\/webkit\/WebView(Client)?;$/)
    const eitri = [...has(/eitri/i), ...typeHas(/[/]eitri[/]/i)]

    frameworks.sort((a, b) => b.weight - a.weight)
    let primary = frameworks[0]?.id ?? "unknown"
    // A native shell with almost no UI of its own around a WebView: the store's site in a frame (checked on screen).
    if ((primary === "views" || primary === "unknown") && layoutsKnown && ownLayouts.length < 6 && !compose.length && webviewUse.length) primary = "webview-shell"
    return {
        primary,
        frameworks,
        reactNative: rn.length ? { bundle: bundle ?? null, hermes, expo: expo.length > 0 } : null,
        web: webRoot ? { root: webRoot, kind: capacitor.length ? "capacitor" : "cordova" } : null,
        layouts: layoutsKnown ? ownLayouts.length : null,
        obfuscatedResources,
        webview: webviewUse.length > 0,
        eitri: eitri.length ? eitri.slice(0, 3) : null,
        unsupported: has(/^lib\/[^/]+\/libunity\.so$/).length ? "Unity (a game engine): out of scope" : null,
    }
}

/**
 * What drew the screen on display, from its uiautomator nodes: the runtime counterpart of detectStack.
 * @returns {{ stack, evidence }}
 */
export function screenStack(nodes, { webviewShare = 0, appStack } = {}) {
    const classes = nodes.map((n) => n.class)
    const count = (re) => classes.filter((c) => re.test(c)).length
    if (webviewShare >= 0.6) return { stack: "webview", evidence: [`a WebView covers ${Math.round(webviewShare * 100)}% of the app`] }
    if (count(/^com\.facebook\.react\./)) return { stack: "react-native", evidence: ["com.facebook.react.* views"] }
    // React Native and Flutter views report plain android.view.* classes: the APK says which one it is.
    if (appStack === "react-native" || appStack === "flutter") return { stack: appStack, evidence: [`the APK's stack (${appStack}); its views report generic Android classes`] }
    if (count(/ComposeView$/)) return { stack: "compose", evidence: [`${count(/ComposeView$/)} ComposeView`] }
    if (count(/io\.flutter|FlutterView/)) return { stack: "flutter", evidence: ["FlutterView"] }
    const named = nodes.filter((n) => n.id).length
    return { stack: "views", evidence: [`${named} views with resource ids`] }
}
