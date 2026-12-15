import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { makeAuthorization, allows } from "../lib/authorization.mjs"
import { printableStrings, readDex, writeDex } from "../lib/dex.mjs"
import { scanEndpoints } from "../lib/endpoints.mjs"
import { readLayouts, readMenus } from "../lib/layouts.mjs"
import { normalizeColor, readResources } from "../lib/resources.mjs"
import { detectStack, screenStack } from "../lib/stack.mjs"
import { parseXml } from "../lib/xml.mjs"
import { openZip, writeZip } from "../lib/zip.mjs"

test("zip: entries written are read back, deflated", () => {
    const zip = openZip(writeZip({ "a.txt": "hello", "res/layout/main.xml": "<LinearLayout/>" }))
    assert.deepEqual(zip.entries.map((e) => e.name), ["a.txt", "res/layout/main.xml"])
    assert.equal(zip.read("a.txt").toString(), "hello")
    assert.equal(zip.read("missing"), null)
})

test("xml: attributes, entities, nesting and line numbers", () => {
    const doc = parseXml(`<?xml version="1.0"?>\n<resources>\n  <string name="buy">Comprar &amp; pagar</string>\n  <!-- c -->\n  <style name="A" parent="B"><item name="android:textSize">14sp</item></style>\n</resources>`)
    assert.equal(doc.name, "resources")
    assert.equal(doc.children[0].text, "Comprar & pagar")
    assert.equal(doc.children[0].line, 3)
    assert.equal(doc.children[1].children[0].attrs.name, "android:textSize")
})

test("dex: string and type tables", () => {
    const dex = readDex(writeDex(["https://loja.vtexcommercestable.com.br/api/catalog_system/pub/products/search", "hello"], ["Lcom/appsflyer/AppsFlyerLib;"]))
    assert.ok(dex.strings.includes("hello"))
    assert.deepEqual(dex.types, ["Lcom/appsflyer/AppsFlyerLib;"])
    assert.deepEqual(printableStrings(Buffer.from("\x00\x01https://api.store.com/v1\x00ab\x00")), ["https://api.store.com/v1"])
})

const HERMES = Buffer.concat([Buffer.from([0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f]), Buffer.from([96, 0, 0, 0]), Buffer.alloc(8)])

test("stack: one signature per technology, React Native's Hermes version, web roots", () => {
    const rn = detectStack({ names: ["assets/index.android.bundle", "lib/arm64-v8a/libhermes.so", "classes.dex"], read: (n) => (n === "assets/index.android.bundle" ? HERMES : null) })
    assert.equal(rn.primary, "react-native")
    assert.deepEqual(rn.reactNative.hermes, { bytecodeVersion: 96 })
    assert.equal(detectStack({ names: ["lib/arm64-v8a/libflutter.so", "lib/arm64-v8a/libapp.so"] }).primary, "flutter")
    const cap = detectStack({ names: ["assets/capacitor.config.json", "assets/public/index.html"] })
    assert.equal(cap.primary, "web")
    assert.deepEqual(cap.web, { root: "assets/public", kind: "capacitor" })
    const compose = detectStack({ names: ["META-INF/androidx.compose.ui_ui.version", "res/layout/a.xml"] })
    assert.equal(compose.primary, "compose")
    const layouts = Array.from({ length: 20 }, (_, i) => `res/layout/screen_${i}.xml`)
    assert.equal(detectStack({ names: layouts }).primary, "views")
})

test("stack: shortened resource paths do not make a Views app look like a WebView shell", () => {
    const names = ["res/-0.xml", "res/-1.png", "META-INF/androidx.appcompat_appcompat.version", "classes.dex"]
    const zipOnly = detectStack({ names, types: ["Landroid/webkit/WebView;"] })
    assert.equal(zipOnly.primary, "views")
    assert.equal(zipOnly.layouts, null, "unknown until apktool names the layouts")
    const decoded = detectStack({ names, types: ["Landroid/webkit/WebView;"], decodedLayouts: ["layout/a.xml"] })
    assert.equal(decoded.primary, "webview-shell")
})

test("screen stack: a WebView covering the app, ComposeView, React Native from the APK", () => {
    assert.equal(screenStack([{ class: "android.webkit.WebView" }], { webviewShare: 0.9 }).stack, "webview")
    assert.equal(screenStack([{ class: "androidx.compose.ui.platform.ComposeView" }]).stack, "compose")
    assert.equal(screenStack([{ class: "android.view.ViewGroup" }], { appStack: "react-native" }).stack, "react-native")
    assert.equal(screenStack([{ class: "android.widget.TextView", id: "title" }]).stack, "views")
})

test("endpoints: platform and account, integrations from create-app's catalog, native SDKs", () => {
    const result = scanEndpoints(
        [
            { file: "classes.dex", strings: ["https://lojaexemplo.vtexcommercestable.com.br/api/catalog_system/pub/products/search/123", "lojaexemplo.myvtex.com", "https://www.w3.org/2000/svg"] },
            { file: "bundle", strings: ['fetch("https://api.yotpo.com/v1/widget/AbCdEf123/products/1/reviews.json")'] },
        ],
        { types: ["Lcom/appsflyer/AppsFlyerLib;", "Lcom/google/firebase/messaging/FirebaseMessaging;"] },
    )
    assert.equal(result.platform.platform, "VTEX")
    assert.equal(result.platform.account, "lojaexemplo")
    assert.ok(!result.hosts.some((h) => h.host === "www.w3.org"), "spec and doc hosts are noise")
    assert.ok(result.apiPaths.some((p) => p.shape.includes("/api/catalog_system/pub/products/search/{n}")))
    assert.ok(result.integrations.some((i) => i.id === "yotpo"))
    assert.deepEqual(result.sdks.map((s) => s.name).sort(), ["AppsFlyer", "Firebase"])
    assert.equal(scanEndpoints([{ file: "x", strings: ["https://minhaloja.myshopify.com/api/2024-01/graphql.json"] }]).platform.shopDomain, "minhaloja.myshopify.com")
})

function decodedFixture() {
    const root = mkdtempSync(join(tmpdir(), "app-clone-res-"))
    const w = (rel, text) => {
        mkdirSync(join(root, rel, ".."), { recursive: true })
        writeFileSync(join(root, rel), text)
    }
    w("AndroidManifest.xml", `<manifest package="br.com.exemplo" android:versionName="5.2"><application android:theme="@style/AppTheme" android:label="@string/app_name">
      <activity android:name=".MainActivity"><intent-filter><action android:name="android.intent.action.MAIN"/><category android:name="android.intent.category.LAUNCHER"/></intent-filter></activity>
      <activity android:name=".ProductActivity"><intent-filter android:autoVerify="true"><action android:name="android.intent.action.VIEW"/><category android:name="android.intent.category.BROWSABLE"/><data android:scheme="https" android:host="www.exemplo.com.br" android:pathPattern=".*/p"/></intent-filter></activity>
    </application></manifest>`)
    w("res/values/colors.xml", `<resources><color name="brand">#E30613</color><color name="brand_alias">@color/brand</color><color name="ink">#CC000000</color></resources>`)
    w("res/values-night/colors.xml", `<resources><color name="brand">#FF5A5F</color></resources>`)
    w("res/values/dimens.xml", `<resources><dimen name="card_radius">8dp</dimen><dimen name="title">18sp</dimen></resources>`)
    w("res/values/strings.xml", `<resources><string name="app_name">Exemplo</string><string name="buy">Comprar</string></resources>`)
    w("res/values-en/strings.xml", `<resources><string name="buy">Buy</string></resources>`)
    w(
        "res/values/styles.xml",
        `<resources><style name="AppTheme" parent="Theme.MaterialComponents.Light.NoActionBar"><item name="colorPrimary">@color/brand_alias</item><item name="fontFamily">@font/inter</item></style>
         <style name="AppTheme.Title"><item name="android:textSize">@dimen/title</item><item name="android:textColor">?attr/colorPrimary</item><item name="android:textStyle">bold</item></style></resources>`,
    )
    w("res/font/inter.xml", `<font-family xmlns:app="http://schemas.android.com/apk/res-auto"><font app:font="@font/inter_regular" app:fontWeight="400"/><font app:font="@font/inter_bold" app:fontWeight="700"/></font-family>`)
    w("res/font/inter_regular.ttf", "ttf")
    w("res/drawable/bg_card.xml", `<shape android:shape="rectangle"><solid android:color="@color/brand"/><corners android:radius="@dimen/card_radius"/><stroke android:width="1dp" android:color="#DDDDDD"/></shape>`)
    w("res/drawable/ic_cart.xml", `<vector android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24"><path android:fillColor="@color/brand" android:pathData="M7 18c-1.1 0-2 .9-2 2z"/></vector>`)
    w(
        "res/layout/item_product.xml",
        `<com.google.android.material.card.MaterialCardView android:layout_width="match_parent" android:layout_height="wrap_content" app:cardCornerRadius="@dimen/card_radius">
           <LinearLayout android:orientation="vertical" android:padding="12dp" android:background="@drawable/bg_card" android:layout_width="match_parent" android:layout_height="wrap_content">
             <ImageView android:id="@+id/product_image" android:layout_width="match_parent" android:layout_height="0dp" app:layout_constraintDimensionRatio="H,3:4" android:scaleType="centerCrop"/>
             <TextView android:id="@+id/product_name" style="@style/AppTheme.Title" android:layout_width="wrap_content" android:layout_height="wrap_content" android:maxLines="2"/>
             <Button android:id="@+id/buy" android:text="@string/buy" android:textAllCaps="true" android:layout_width="match_parent" android:layout_height="48dp"/>
           </LinearLayout>
         </com.google.android.material.card.MaterialCardView>`,
    )
    w("res/menu/bottom_nav.xml", `<menu><item android:id="@+id/nav_cart" android:title="@string/buy" android:icon="@drawable/ic_cart"/></menu>`)
    return root
}

test("resources: colors, theme with ?attr and @color chains resolved, fonts, shapes, vectors, strings per locale, manifest links", () => {
    const res = readResources(decodedFixture())
    assert.equal(normalizeColor("#CC000000"), "#000000CC")
    assert.equal(res.colors.brand_alias, "#E30613")
    assert.equal(res.colors.ink, "#000000CC")
    assert.equal(res.nightColors.brand, "#FF5A5F")
    assert.equal(res.theme.items.colorPrimary, "#E30613")
    assert.equal(res.theme.inherits, "Theme.MaterialComponents.Light.NoActionBar")
    assert.equal(res.styles["AppTheme.Title"].items["android:textColor"], "#E30613", "?attr/colorPrimary resolved through the app theme")
    assert.equal(res.strings.en.buy, "Buy")
    assert.deepEqual(res.fonts.find((f) => f.name === "inter").members.map((m) => m.weight), [400, 700])
    assert.deepEqual(res.drawables.shapes.bg_card.radius, { all: 8 })
    assert.equal(res.drawables.shapes.bg_card.fill, "#E30613")
    assert.match(res.drawables.vectors.ic_cart.svg, /<path d="M7 18c-1.1 0-2 .9-2 2z" fill="#E30613"\/>/)
    assert.equal(res.manifest.package, "br.com.exemplo")
    assert.deepEqual(res.manifest.links[0].hosts, ["www.exemplo.com.br"])
    assert.ok(res.manifest.activities.find((a) => a.name === ".MainActivity").launcher)
})

test("layouts: each view with its style merged, references resolved and the CSS it means", () => {
    const root = decodedFixture()
    const res = readResources(root)
    const { layouts, ids } = readLayouts(root, res)
    assert.deepEqual(Object.keys(ids).sort(), ["buy", "product_image", "product_name"])
    const card = layouts.find((l) => l.name === "item_product").root
    assert.equal(card.css["border-radius"], "8px")
    const column = card.children[0]
    assert.equal(column.css["flex-direction"], "column")
    assert.equal(column.css.padding, "12px")
    assert.equal(column.css["background-color"], "#E30613")
    assert.equal(column.css["border-radius"], "8px")
    assert.match(column.css.border, /1px solid #DDDDDD/)
    const [image, name, buy] = column.children
    assert.equal(image.css["object-fit"], "cover")
    assert.equal(image.css["aspect-ratio"], "3 / 4")
    assert.equal(name.css["font-size"], "18px")
    assert.equal(name.css["font-weight"], "700")
    assert.equal(name.css.color, "#E30613")
    assert.equal(name.css["-webkit-line-clamp"], "2")
    assert.equal(buy.text, "Comprar")
    assert.equal(buy.css["text-transform"], "uppercase")
    const [menu] = readMenus(root, res)
    assert.deepEqual(menu.items[0], { id: "nav_cart", title: "Comprar", icon: "ic_cart", showAsAction: null, line: 1 })
})

test("authorization: code needs a named authorization; levels are ordered", () => {
    assert.throws(() => makeAuthorization({ level: "code", packageName: "x" }), /authorized-by/)
    assert.throws(() => makeAuthorization({ level: "everything", packageName: "x" }), /level/)
    const auth = makeAuthorization({ level: "code", authorizedBy: "Loja Exemplo — contrato 2026-114", packageName: "x" })
    assert.ok(allows(auth, "resources") && allows(auth, "code"))
    assert.ok(!allows(makeAuthorization({ level: "resources", packageName: "x" }), "code"))
})
