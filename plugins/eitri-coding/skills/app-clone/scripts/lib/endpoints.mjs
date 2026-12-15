// The backend and the third-party services an app talks to, from the literals in its files — the native
// counterpart of a site capture's network.json. Strings in, classification out:
//
//   platform      VTEX (account), Wake, Shopify (shop domain): what create-app's template needs
//   hosts         every host, with how often it appears and sample URLs (API paths included)
//   integrations  services create-app knows (reviews, video, chat…) through its own catalog, with ids
//   sdks          native SDKs from the class names (analytics, push, attribution…): `native` in the app
import { detectIntegrations } from "../../../create-app/scripts/lib/integrations.mjs"

const URL_RE = /\bhttps?:\/\/[a-z0-9.-]+\.[a-z]{2,}(?::\d+)?(?:\/[^\s"'<>\\`{}|^]*)?/gi
const HOST_RE = /\b(?:[a-z0-9-]+\.)+(?:com\.br|com|net|io|tech|store|app|br|co)\b/gi
const NOISE = /(^|\.)(w3\.org|android\.com|schemas\.android\.com|apache\.org|googleapis\.com\/auth|google\.com\/policies|xmlpull\.org|ns\.adobe\.com|example\.com|github\.com|gstatic\.com|facebook\.com\/(?:dialog|tr)|schema\.org|reactnative\.dev|reactjs\.org|fb\.me|mozilla\.org|unicode\.org|json-schema\.org|slf4j\.org|qos\.ch|rfc-editor\.org|ietf\.org|jetbrains\.com|issuetracker\.google\.com|usenix\.org|dashif\.org|aomedia\.org|swmansion\.com|docs\.sentry\.io|flutter\.dev|developer\.apple\.com|schemas\.microsoft\.com|goo\.gle|g\.co|default\.url|xml\.org|ibm\.com|kotlinlang\.org|square\.github\.io|developer\.android\.com|play\.google\.com|support\.google\.com|opensource\.org|creativecommons\.org|gnu\.org)$/i

const VTEX = /(?:^|\.)([a-z0-9][a-z0-9-]*)\.(vtexcommercestable\.com\.br|vtexcommercebeta\.com\.br|myvtex\.com|vtexassets\.com|vteximg\.com\.br|vtexpayments\.com\.br)$/i
const WAKE = /(?:^|\.)(?:([a-z0-9][a-z0-9-]*)\.fbitsstatic\.net|fbits\.net|fbits\.store|wake\.tech|wakecommerce\.com\.br)$/i
const SHOPIFY = /(?:^|\.)([a-z0-9][a-z0-9-]*\.myshopify\.com)$/i

const SDKS = [
    ["Firebase", /^Lcom\/google\/firebase\//, "analytics/push: native build"],
    ["Google Analytics", /^Lcom\/google\/android\/gms\/analytics\//, "analytics: native build"],
    ["AppsFlyer", /^Lcom\/appsflyer\//, "attribution: native build"],
    ["Adjust", /^Lcom\/adjust\/sdk\//, "attribution: native build"],
    ["Branch", /^Lio\/branch\//, "deep links: native build"],
    ["Braze", /^Lcom\/braze\//, "CRM/push: native build"],
    ["OneSignal", /^Lcom\/onesignal\//, "push: native build"],
    ["CleverTap", /^Lcom\/clevertap\//, "CRM/push: native build"],
    ["Insider", /^Lcom\/useinsider\//, "CRM/personalization: native build"],
    ["Salesforce Marketing Cloud", /^Lcom\/salesforce\/marketingcloud\//, "CRM/push: native build"],
    ["Dynatrace", /^Lcom\/dynatrace\//, "monitoring: native build"],
    ["Sentry", /^Lio\/sentry\//, "monitoring: native build"],
    ["Facebook SDK", /^Lcom\/facebook\/(appevents|login|share)\//, "login/analytics: native build"],
    ["Google Sign-In", /^Lcom\/google\/android\/gms\/auth\/api\/signin\//, "social login: native build"],
    ["Algolia", /^Lcom\/algolia\//, "search: API — rebuild with Eitri.http"],
    ["Zendesk", /^Lzendesk\//, "chat/help: native build"],
    ["Blip", /^Lnet\/take\/blipchat\//, "chat: native build"],
    ["Mercado Pago", /^Lcom\/mercadopago\//, "payments: native build"],
    ["Clarity", /^Lcom\/microsoft\/clarity\//, "session replay: native build"],
]

/**
 * @param sources  [{ file, strings: string[] }] — DEX strings, the JS bundle's literals, text resources and assets
 * @param types    DEX class names, for the SDKs
 */
export function scanEndpoints(sources, { types = [] } = {}) {
    const hosts = new Map()
    const urls = new Set()
    const note = (host, url, file) => {
        host = host.toLowerCase().replace(/\.$/, "")
        if (NOISE.test(host) || /^\d+\.\d+/.test(host) || host.split(".").length < 2) return
        const entry = hosts.get(host) ?? { host, count: 0, samples: [], files: new Set() }
        entry.count++
        entry.files.add(file)
        if (url && entry.samples.length < 5 && !entry.samples.includes(url)) entry.samples.push(url.length > 200 ? `${url.slice(0, 200)}…` : url)
        hosts.set(host, entry)
    }
    for (const { file, strings } of sources) {
        for (const s of strings) {
            if (s.length > 20000) continue
            for (const url of s.match(URL_RE) ?? []) {
                urls.add(url)
                try {
                    note(new URL(url).hostname, url, file)
                } catch {}
            }
            // Bare hosts in config strings ("account.vtexcommercestable.com.br").
            for (const host of s.match(HOST_RE) ?? []) if (VTEX.test(host) || WAKE.test(host) || SHOPIFY.test(host)) note(host, null, file)
        }
    }
    const list = [...hosts.values()].map((h) => ({ ...h, files: [...h.files].slice(0, 5) })).sort((a, b) => b.count - a.count)
    return {
        platform: platformOf(list),
        hosts: list.slice(0, 120),
        apiPaths: apiPaths([...urls]),
        integrations: detectIntegrations({ urls: [...urls] }),
        sdks: sdksOf(types),
    }
}

function platformOf(hosts) {
    const vote = { VTEX: new Map(), WAKE: new Map(), SHOPIFY: new Map() }
    for (const { host, count } of hosts) {
        let m
        if ((m = VTEX.exec(host)) && !/^(www|io|api|portal|help|developers|apps)$/.test(m[1])) vote.VTEX.set(m[1], (vote.VTEX.get(m[1]) ?? 0) + count)
        else if ((m = WAKE.exec(host))) vote.WAKE.set(m[1] ?? "", (vote.WAKE.get(m[1] ?? "") ?? 0) + count)
        else if ((m = SHOPIFY.exec(host))) vote.SHOPIFY.set(m[1], (vote.SHOPIFY.get(m[1]) ?? 0) + count)
    }
    const total = (map) => [...map.values()].reduce((a, b) => a + b, 0)
    const ranked = Object.entries(vote).filter(([, map]) => map.size).sort((a, b) => total(b[1]) - total(a[1]))
    if (!ranked.length) return null
    const [platform, map] = ranked[0]
    const top = [...map.entries()].sort((a, b) => b[1] - a[1])[0][0]
    return {
        platform,
        ...(platform === "VTEX" ? { account: top } : platform === "SHOPIFY" ? { shopDomain: top } : top ? { account: top } : {}),
        evidence: [...map.entries()].slice(0, 3).map(([k, n]) => `${k || platform.toLowerCase()} ×${n}`),
        others: ranked.slice(1).map(([p]) => p),
    }
}

/** Distinct API path shapes (ids and numbers collapsed), the endpoints a rebuild calls. */
function apiPaths(urls) {
    const shapes = new Map()
    for (const url of urls) {
        let u
        try {
            u = new URL(url)
        } catch {
            continue
        }
        if (!/\/(api|graphql|_v|v\d|rest|catalog|checkout|search|reviews?)\b/i.test(u.pathname)) continue
        const shape = `${u.hostname}${u.pathname.replace(/\/\d+(?=\/|$)/g, "/{n}").replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, "{uuid}")}`
        shapes.set(shape, url)
    }
    return [...shapes.entries()].slice(0, 200).map(([shape, sample]) => ({ shape, sample }))
}

function sdksOf(types) {
    const found = []
    for (const [name, re, support] of SDKS) {
        const hit = types.find((t) => re.test(t))
        if (hit) found.push({ name, support, evidence: hit })
    }
    return found
}
