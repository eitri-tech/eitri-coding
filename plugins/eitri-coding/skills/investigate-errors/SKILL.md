---
name: investigate-errors
description: Investigate production errors of Eitri apps with the Eitri Manager MCP — the AI side of the Matrix Log Monitor. Confirms an error spike, finds when it started and whether other apps spiked with it, isolates the failing SDK call, ties it to a mini-app release, config edit or store-platform outage, sizes the impact on checkouts and sales, and recommends a fix. Use when the user asks "what happened to <app> today", "why did errors go up", "o que aconteceu com a americanas hoje", "aumento de erros", "error spike", "o Log Monitor está vermelho", mentions a percentage jump in errors, or wants a root cause for failures in an Eitri Shopping app. Eitri ADMIN accounts only.
---

# investigate-errors

Turns "errors went up 1200%" into a cause, a scope and a next step. The data comes from the **eitri-manager MCP** (plugin `eitri-manager` server), which reads the same Datadog logs as the Matrix Log Monitor (`https://matrix.eitri.tech/log-monitor`) through eitri-manager-api, plus everything else that changed on the app.

## Preconditions

1. The MCP is connected and the user is an Eitri **ADMIN**: `get_error_overview` must be in the tool list. If the MCP tools are missing entirely, tell the user to run `/mcp` and log in to `plugin:eitri-coding:eitri-manager`. If only the error tools are missing, the account is not an ADMIN: manager-api serves these logs, sales and crashes to admins only, and the MCP hides those tools and the `investigate_error_spike` prompt from everyone else. Say so and stop the investigation. A member of the app's organization can still see what changed on it with `get_change_timeline`; offer that, and nothing more.
2. Logs are kept **15 days** and live sales the last **7 days**. Anything older can't be investigated from them; say so.

## Tools

| Tool | Who | Answers |
|---|---|---|
| `get_error_overview` | ADMIN | How bad, against the previous period of the same length? Which apps, with what severity? When did each spike begin (`trend.onset`)? Did other apps spike at the same time (`sharedOnsets`, `onsetSharedWith`)? |
| `get_application_errors` | ADMIN | For one app: totals, series with onset and peak (overall and per category), error groups (new or grown), and breakdowns by platform, mini-app, mini-app version and HTTP status. |
| `breakdown_errors` | ADMIN | What grew? Up to 4 dimensions under any filter, each value against the previous period. |
| `search_error_events` | ADMIN | The raw events: real messages, devices, routes. Shopper data is already redacted. |
| `get_change_timeline` | everyone with access to the app | What changed before the onset: mini-app publishes and rollbacks to production, remote config edits (paths only), Luminus CSS and theme changes, native builds, incidents. |
| `get_checkout_health` | ADMIN | Real failures vs card declines (CHK0223) vs VTEX anti-flood blocks (CHK0328), per funnel stage, method and code. |
| `get_live_sales` | ADMIN | Orders and revenue of a day (`date`, today by default) or of a `from`/`to` window of the last 7 days, against the same day or window a week before, with the last 15 minutes' checkout failure rate. |
| `list_native_crashes` | ADMIN | Native crashes (Crashlytics) per platform and version. |

For admins, the MCP also exposes the `investigate_error_spike` prompt, which runs the same playbook.

## Rules

- **Rate limit.** The log queries share Datadog's per-organization limit with the Matrix Log Monitor. Never repeat a call with the same arguments, never loop, and keep the defaults small (`pageSize` 10–20, `limit` 5–10). On `appLogs.rate.limited`, wait the time it gives ("Retry after Ns"), then continue with fewer, broader calls. A `stale` answer is the last good one: say so in the report.
- **Read only.** Investigating never writes. Recommend rollbacks or config restores, and run them only when the user explicitly approves. Every write tool previews first and needs `confirm: true`.
- **Evidence or nothing.** Each claim in the report points at a tool result. When the data doesn't show a cause, say "not determined" and list what would settle it. Never present a guess as the cause.
- **Times:** the tools speak UTC. Report onset and peak in both America/Sao_Paulo and UTC.
- **Privacy.** Don't copy session ids, cart ids or user emails into a report meant for a store. Event messages are already redacted.

## Playbook

Keep the period the user asked for (`range: "today"`, `"24h"`, `"7d"`, or explicit `startTime`/`endTime`) on every call.

1. **Confirm and locate.** `get_error_overview` with `search: "<app name>"`. Take the `applicationId` (and `store` for a multi-store app such as mf-base), the change, the severity reasons and `trend.onset`.
2. **Alone or shared?** Read `onsetSharedWith` on the row and `sharedOnsets`. If they're empty because the search filtered the list, call once more without `search`. Many apps spiking within the same bucket means a **shared cause**: a store platform (VTEX, Wake or Shopify) or a DNS/network problem, not this app's code. That changes the rest of the investigation: confirm the same error groups show up in the other apps (`breakdown_errors` with `dimensions: ["applicationId"]`, filtered by the group's `method`/`errorMessage`).
3. **Profile.** `get_application_errors`: which category grew, onset vs peak, still `ongoing`? Which groups are `isNew` or grew most?
4. **Isolate the call.** `breakdown_errors` with `dimensions: ["method", "code", "httpStatus"]` (add `"store"` for multi-store). Then filter to the top grown group.
5. **Tie it to a release.** `breakdown_errors` with `dimensions: ["eitriApp", "appVersion", "platform"]` on that group. `appVersion` is the **mini-app's** published version. A version published inside the window always looks new and huge, so compare its share of the errors with the previous version's share instead of reading its growth alone.
6. **What changed.** `get_change_timeline` for a window that starts a few hours before the onset. A production publish of the failing mini-app, or a config edit to `prod`, just before the onset is a strong lead. A change hours or days earlier, with errors flat until the onset, is not.
7. **Read real events.** `search_error_events` filtered to the group (`method`, plus `errorMessage` when the group's `messageFilterable` is true), `pageSize: 10`.
8. **Impact.** `get_checkout_health` (is it failures, or declines and anti-flood blocks?) and `get_live_sales`: `date` for the day, or `from`/`to` around the spike when it crosses midnight (never both; `to` needs `from`). Add `list_native_crashes` if a native release is in play.

## Reading the signals

| Signal | Usually means |
|---|---|
| `Unable to resolve host "<account>.vtexcommercestable.com.br"` | DNS or network failure toward the store platform. Not the app. Often shared across apps. |
| `Eitri.HttpServiceError.timeOutExceeded` | The store didn't answer in time: platform slowness or outage, sometimes the shopper's network. |
| `httpStatus` "(not set)" dominating | No HTTP answer at all (timeouts, DNS, JS errors). Look at the messages. To filter on a "(not set)" value, pass `"__missing__"`. |
| HTTP 5xx from one method | Store-side failure of that endpoint. Check the platform status page. |
| HTTP 429 | The store or VTEX is throttling. Look for a traffic peak or a retry loop in the app. |
| `kind: DECLINED` (CHK0223) or `BLOCKED` (CHK0328) growing | Shopper behaviour: declined cards, people retrying. Not an app failure. |
| Errors from one mini-app version only, starting at its publish | Regression in that release: recommend rolling back that mini-app. |
| Config edit to `prod` right before the onset | Likely cause. `restore_environment_config` with the event's `restoreToBeforeId` brings back the previous config (preview first). |
| Errors high but sales up vs last week | Real but non-blocking errors, or a traffic peak. Weigh the error rate, not the absolute count. |

Methods such as `createSession`/`updateSession` (identity), `simulateCart`/`getCartById` (cart and shipping) and payment calls come from the Eitri Shopping SDKs. To see what a method does, or to find the code that calls it in a mini-app repo, use the `eitri-shopping` skill.

## In a mini-app repository

When the investigation points at one mini-app and its repo is open:

1. Find the failing SDK call: grep the method name (e.g. `simulateCart`) under `src/`, then read how errors from it are handled.
2. Compare the published version (from the timeline: `toVersion`) with the repo's history (`git log`, tags) to see what changed in that release.
3. Propose a fix following `eitri-specialist`'s runtime-safety rules (defensive guards, user-facing fallbacks). Publish only through the normal flow (`eitri push-version` → `publish_revision`) and only with the user's approval.

## Report

Answer with:

- **What happened:** one or two sentences.
- **When:** onset, peak, still ongoing or not (São Paulo and UTC).
- **Scope:** failing call or group, apps (shared or not), stores, platforms, mini-apps and versions, with the share of the total.
- **Probable cause:** what it lines up with, your confidence and the evidence. Say "not determined" when it isn't.
- **Impact:** failures vs declines and blocks, and sales against last week.
- **Next steps:** concrete actions (roll back mini-app X to version Y, restore the config edit, contact the platform, watch for N hours). Nothing is applied without approval.
