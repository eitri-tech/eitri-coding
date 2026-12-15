import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { linkScreen, loadSource, sourcesMarkdown } from "../lib/link.mjs"
import { extractStyles, findText, hermesNamedStyles, parseLiteral, screenNames, translationKey } from "../lib/rn.mjs"
import { parseDetails, parseSearch, rankCandidates } from "../lib/playstore.mjs"
import { densityFor, parseAppLinks, parseInsets, parsePmPath, parseWmDensity, parseWmSize } from "../lib/adb.mjs"
import { parseUiDump, screenStructure } from "../lib/uiTree.mjs"

// A minified Metro bundle: a StyleSheet, an inline style, a navigator and an i18n dictionary.
const BUNDLE =
    `__d(function(g,r,i,a,m,e,d){var s=r(d[0]).StyleSheet.create({card:{flex:1,backgroundColor:"#FFF",borderRadius:8,padding:12},price:{fontSize:16,fontWeight:"700",color:"#E30613"}});` +
    `var t={"pdp.buy":"Comprar agora","pdp.share":"Compartilhar"};` +
    `function P(p){return h(View,{style:s.card},h(Text,{style:s.price},p.price),h(Button,{title:f({id:"pdp.buy"}),style:{marginTop:8,height:48}}))}` +
    `S.Screen({name:"ProductDetail",component:P});r(d[1]).AppRegistry.registerComponent("LojaExemplo",function(){return App})},42,[1,2]);`

test("object literals: values kept, expressions raw, non-literals rejected", () => {
    const { value } = parseLiteral(`{a:1,'b':"x",c:{d:-0.5},e:[1,"y"],f:theme.primary,...base}`, 0)
    assert.deepEqual(value, { a: 1, b: "x", c: { d: -0.5 }, e: [1, "y"], f: { raw: "theme.primary" }, "...": ["base"] })
    assert.equal(parseLiteral(`{a, b}`, 0), null, "shorthand is code, not data")
})

test("React Native: StyleSheets by name, lone style objects, screen names", () => {
    const { sheets, styles, named } = extractStyles(BUNDLE)
    assert.equal(sheets.length, 1)
    assert.deepEqual(sheets[0].styles.price, { fontSize: 16, fontWeight: "700", color: "#E30613" })
    assert.deepEqual(styles.map((s) => s.style), [{ marginTop: 8, height: 48 }])
    assert.deepEqual(named.map((n) => n.name), ["card", "price"])
    assert.deepEqual(screenNames(BUNDLE), { screens: ["ProductDetail", "LojaExemplo"], roots: ["LojaExemplo"] })
})

test("Hermes output: register-built named styles with theme values", () => {
    const hermes = [
        "        r3 = function(a0) { // Environment: r1",
        "            r0 = {};",
        "            r1 = {'color': null, 'fontSize': 14, 'fontFamily': 'Inter-SemiBold'};",
        "            r2 = a0;",
        "            r2 = r2.buttonBg;",
        "            r1['color'] = r2;",
        "            r0['buyText'] = r1;",
        "            r1 = {'marginTop': 8, 'borderRadius': 4};",
        "            r0['buyButton'] = r1;",
    ].join("\n")
    assert.deepEqual(
        hermesNamedStyles(hermes).map(({ name, style, line }) => ({ name, style, line })),
        [
            { name: "buyText", style: { color: { raw: "theme.buttonBg" }, fontSize: 14, fontFamily: "Inter-SemiBold" }, line: 7 },
            { name: "buyButton", style: { marginTop: 8, borderRadius: 4 }, line: 9 },
        ],
    )
})

test("texts in the bundle: a translation entry leads to its key", () => {
    const [hit] = findText(BUNDLE, "Comprar agora")
    assert.equal(translationKey(BUNDLE, hit), "pdp.buy")
    assert.equal(findText(BUNDLE, "x").length, 0, "single letters are never searched")
})

test("link: a React Native text → the component using its i18n key and the named styles it applies", () => {
    const dir = mkdtempSync(join(tmpdir(), "app-clone-link-"))
    mkdirSync(join(dir, "code"), { recursive: true })
    mkdirSync(join(dir, "rn"), { recursive: true })
    writeFileSync(join(dir, "code", "bundle.js"), BUNDLE)
    writeFileSync(join(dir, "rn", "styles.json"), JSON.stringify(extractStyles(BUNDLE)))
    const ui = {
        name: "pdp",
        stack: { stack: "react-native" },
        sections: [{ index: 0, dp: { y: 0, h: 800 }, image: "sections/01.png" }],
        nodes: [
            { path: "0", type: "TextView", text: "Comprar agora", dp: { x: 16, y: 600, w: 343, h: 48 } },
            { path: "1", type: "TextView", text: "R$ 99,90", dp: { x: 16, y: 500, w: 100, h: 20 } },
        ],
    }
    const result = linkScreen(ui, loadSource(dir))
    const buy = result.nodes[0].sources
    assert.equal(buy[0].via, "bundle:i18n:pdp.buy")
    assert.deepEqual(buy[0].nearStyles[0].style, { marginTop: 8, height: 48 })
    assert.deepEqual(result.coverage, { views: 2, linked: 1, share: 0.5 })
    assert.match(sourcesMarkdown(result, ui), /"R\$ 99,90" .* no source \(data from the API/)
})

const SEARCH = `<a href="/store/apps/details?id=br.com.exemplo"></a><a href="/store/apps/details?id=com.outra"></a><a href="/store/apps/details?id=br.com.exemplo"></a>`
const DETAILS = `<meta property="og:title" content="Loja Exemplo: Moda e Casa - Apps no Google Play"><meta property="og:image" content="https://play-lh.googleusercontent.com/AbC123=s0-br30"><meta name="appstore:developer_url" content="https://www.lojaexemplo.com.br">
<a href="/store/apps/developer?id=Loja+Exemplo"><span>Loja Exemplo S&amp;A</span></a>
<a class="Si6A0c RrSxVb" href="https://www.lojaexemplo.com.br" target="_blank" aria-label="Site https://www.lojaexemplo.com.br will open in a new window or tab.">
<a class="Si6A0c RrSxVb" href="mailto:sac@lojaexemplo.com.br" aria-label="E-mail sac@lojaexemplo.com.br will open">
<a class="Si6A0c RrSxVb" href="https://www.lojaexemplo.com.br/privacidade" aria-label="Política de privacidade https://www.lojaexemplo.com.br/privacidade will open">
<img src="https://play-lh.googleusercontent.com/Shot1=w526-h296-rw" srcset="x 2x" class="T75of" alt="Captura de tela 1 de 6" itemprop="image" />`

test("Play Store: search order, listing details, store site and icon at 512 px", () => {
    assert.deepEqual(parseSearch(SEARCH), ["br.com.exemplo", "com.outra"])
    const d = parseDetails(DETAILS, "br.com.exemplo")
    assert.equal(d.title, "Loja Exemplo: Moda e Casa")
    assert.equal(d.developer, "Loja Exemplo S&A")
    assert.equal(d.icon512, "https://play-lh.googleusercontent.com/AbC123=s512")
    assert.equal(d.storeUrl, "https://www.lojaexemplo.com.br")
    assert.equal(d.storeHostFrom, "website")
    assert.equal(d.email, "sac@lojaexemplo.com.br")
    assert.deepEqual(d.screenshots, ["https://play-lh.googleusercontent.com/Shot1=s0"])
    const onlyPrivacy = parseDetails(DETAILS.replace(/<meta name="appstore:developer_url"[^>]+>/, "").replace(/<a class="Si6A0c RrSxVb" href="https:\/\/www\.lojaexemplo\.com\.br" [^>]+>/, ""))
    assert.equal(onlyPrivacy.storeUrl, null, "a privacy page only hints at the store's site")
    assert.equal(rankCandidates("loja exemplo", [{ package: "com.outra", title: "Outra" }, d])[0].package, "br.com.exemplo")
})

test("adb output parsers", () => {
    assert.deepEqual(parseWmSize("Physical size: 1080x2400\nOverride size: 1080x2340").current, { width: 1080, height: 2340 })
    assert.equal(parseWmDensity("Physical density: 420\nOverride density: 461").current, 461)
    assert.equal(densityFor(1080, 375), 461)
    assert.deepEqual(parsePmPath("package:/data/app/x/base.apk\npackage:/data/app/x/split_config.arm64_v8a.apk\n"), ["/data/app/x/base.apk", "/data/app/x/split_config.arm64_v8a.apk"])
    assert.deepEqual(parseAppLinks("  br.com.exemplo:\n    ID: 1\n    Domain verification state:\n      www.exemplo.com.br: verified\n      exemplo.com.br: 1024\n"), { "www.exemplo.com.br": "verified", "exemplo.com.br": "1024" })
    assert.deepEqual(parseInsets("InsetsSource id=3 type=statusBars frame=[0,0][1080,136] visible=true").statusBar, { x: 0, y: 0, w: 1080, h: 136 })
})

test("view tree: dp boxes, a native BottomNavigationView, a WebView screen", () => {
    const xml = `<hierarchy><node class="android.widget.FrameLayout" package="br.com.exemplo" bounds="[0,0][1080,2400]">
      <node class="android.webkit.WebView" package="br.com.exemplo" bounds="[0,0][1080,2200]"/>
      <node class="com.google.android.material.bottomnavigation.BottomNavigationView" package="br.com.exemplo" resource-id="br.com.exemplo:id/nav" bounds="[0,2200][1080,2400]">
        <node class="android.widget.FrameLayout" package="br.com.exemplo" clickable="true" selected="true" resource-id="br.com.exemplo:id/nav_home" content-desc="Início" bounds="[0,2200][360,2400]"/>
        <node class="android.widget.FrameLayout" package="br.com.exemplo" clickable="true" resource-id="br.com.exemplo:id/nav_cart" content-desc="Sacola" bounds="[360,2200][720,2400]"/>
        <node class="android.widget.FrameLayout" package="br.com.exemplo" clickable="true" resource-id="br.com.exemplo:id/nav_account" content-desc="Conta" bounds="[720,2200][1080,2400]"/>
      </node></node></hierarchy>`
    const { nodes } = parseUiDump(xml, { density: 480 })
    assert.deepEqual(nodes[2].dp, { x: 0, y: 733.3, w: 360, h: 66.7 })
    const s = screenStructure(nodes)
    assert.equal(s.package, "br.com.exemplo")
    assert.equal(s.webview.share, 0.9)
    assert.equal(s.bottomNav.native, true)
    assert.deepEqual(s.bottomNav.items.map((i) => [i.id, i.label, i.selected]), [
        ["nav_home", "Início", true],
        ["nav_cart", "Sacola", false],
        ["nav_account", "Conta", false],
    ])
})
