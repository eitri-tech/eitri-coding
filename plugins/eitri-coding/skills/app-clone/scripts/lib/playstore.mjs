// The public Google Play listing of an app: search by name, then its details page — package, title, developer,
// the developer's site (create-app runs detect-store on it), the 512 px icon, the screenshots. Pure parsers;
// the CLI fetches.

const decode = (s) => s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">")

/** Package ids in the order the search page lists them. */
export function parseSearch(html) {
    const seen = new Set()
    for (const m of html.matchAll(/\/store\/apps\/details\?id=([a-zA-Z][\w]*(?:\.[\w]+)+)/g)) seen.add(m[1])
    return [...seen]
}

/** A Play image URL at a given size (`=s512`; `=s0` is the original upload). */
export const sizedImage = (url, size = 512) => (url ? url.replace(/=[^/=]*$/, "").replace(/=.*$/, "") + `=s${size}` : null)
const fullImage = (url) => (url ? url.replace(/=[^/]*$/, "") + "=s0" : null)

export function parseDetails(html, packageName) {
    const meta = (name) => {
        const m = new RegExp(`<meta (?:property|name|itemprop)="${name}" content="([^"]*)"`, "i").exec(html)
        return m ? decode(m[1]) : null
    }
    const title = (meta("og:title") ?? "").replace(/\s*[-–]\s*(Apps on Google Play|Apps no Google Play|Aplicaciones en Google Play)\s*$/i, "").trim() || null
    const developerRaw = /href="\/store\/apps\/(?:dev|developer)\?id=[^"]+"><span>([^<]+)<\/span>/.exec(html)?.[1]
    const developer = developerRaw ? decode(developerRaw) : null
    const contacts = { website: null, privacy: null, email: null }
    for (const m of html.matchAll(/<a [^>]*href="([^"]+)"[^>]*aria-label="([^"]+)"/g)) {
        const [href, label] = [decode(m[1]), decode(m[2])]
        if (!/^(https?:|mailto:)/.test(href)) continue
        if (/^mailto:/.test(href)) contacts.email ??= href.slice(7)
        else if (/^(Site|Website|Sitio web)\b/i.test(label)) contacts.website ??= href
        else if (/(privacidade|privacy|privacidad)/i.test(label) && !/policies\.google\.com/.test(href)) contacts.privacy ??= href
    }
    const developerUrl = /^https?:/.test(meta("appstore:developer_url") ?? "") ? meta("appstore:developer_url") : null
    const screenshots = [...new Set([...html.matchAll(/<img src="(https:\/\/play-lh\.googleusercontent\.com\/[^"=]+)=[^"]*"[^>]*alt="(?:Captura de tela|Screenshot image|Screenshot|Imagen de captura)[^"]*"/gi)].map((m) => `${m[1]}=s0`))]
    const icon = meta("og:image")
    // The store's site: the listing's website, else the developer URL; a privacy page only hints at it
    // (it is often a group or legal domain), so it never becomes storeUrl by itself.
    const sites = [["website", contacts.website], ["developer_url", developerUrl], ["privacy", contacts.privacy]].filter(([, v]) => v)
    let storeHost = null
    let storeHostFrom = null
    for (const [from, s] of sites) {
        try {
            storeHost = new URL(s).hostname.replace(/^www\./, "")
            storeHostFrom = from
            break
        } catch {}
    }
    return {
        package: packageName ?? meta("appstore:bundle_id"),
        title,
        developer,
        description: meta("description"),
        icon: fullImage(icon),
        icon512: sizedImage(icon, 512),
        screenshots,
        website: contacts.website ?? developerUrl,
        privacy: contacts.privacy,
        email: contacts.email,
        storeUrl: storeHost && storeHostFrom !== "privacy" ? `https://${storeHost.split(".").length === 2 || /\.com\.br$/.test(storeHost) && storeHost.split(".").length === 3 ? "www." : ""}${storeHost}` : null,
        storeHost,
        storeHostFrom,
    }
}

export const searchUrl = (query, { hl = "pt_BR", gl = "BR" } = {}) => `https://play.google.com/store/search?q=${encodeURIComponent(query)}&c=apps&hl=${hl}&gl=${gl}`
export const detailsUrl = (pkg, { hl = "pt_BR", gl = "BR" } = {}) => `https://play.google.com/store/apps/details?id=${encodeURIComponent(pkg)}&hl=${hl}&gl=${gl}`

/** Ranks search results for a store name: a title or developer that contains the name first. */
export function rankCandidates(query, details) {
    const norm = (s) => (s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    const q = norm(query)
    return details
        .map((d, order) => ({ ...d, score: (norm(d.title).includes(q) ? 2 : 0) + (norm(d.developer).includes(q) ? 2 : 0) + (norm(d.package).includes(q.replace(/\s+/g, "")) ? 1 : 0) - order * 0.01 }))
        .sort((a, b) => b.score - a.score)
}
