---
name: ab-testing
description: Run an A/B test of an Eitri mini-app end to end with the Eitri Manager MCP, to raise conversion. Writes the hypothesis and decision rule, builds the variant revision, tags the analytics with the mini-app version, sizes the test, creates it in a development environment, then in production with approval, follows errors and changes while it runs, evaluates the result (sample-ratio check, lift, confidence interval, p-value) and finishes it by publishing the winner. Use when the user says "A/B test", "split test", "teste A/B", "testar uma variação", "testar duas versões da home", "aumentar a conversão da home/PDP/checkout", "which version converts better", "qual versão converte melhor", "como está o teste A/B", "pausar/encerrar o teste", or asks about an existing test's status or result.
---

# ab-testing

Turns "I think this change sells more" into a decision backed by data. Users opening one mini-app in one environment are drawn to one of its revisions by weight; the test runs, the numbers come in, and the winner is published. The test itself lives in the Eitri Console and is driven through the **eitri-manager MCP** (plugin `eitri-manager` server). The `run_ab_test` prompt of that MCP walks through the same flow.

## How a test works

- A test belongs to **one mini-app in one environment**. Its variants are **revisions** of that mini-app (pushed with `eitri push-version`), each with an integer `weight` in percent.
- The **control** is the environment's **published** revision of the mini-app: what everyone outside the test gets, and what everyone falls back to when the test is paused, expires or finishes without a winner. Put it in the test as a variant, or there is nothing to compare with.
- The split is served only while the test is ACTIVE, inside its dates, and only on a mini-app that has a published revision in that environment. Creating (or editing the variants) promotes their artifacts to the environment and rewrites its configure: users get the variants **at once** when `startAt` is now or past.
- **One ACTIVE test per mini-app and environment.** Finishing is final: a FINISHED test can't be resumed or edited.
- States (`list_ab_tests`, `get_ab_test`): `scheduled` (ACTIVE, `startAt` ahead), `running`, `expired` (ACTIVE past `endAt`; a job marks it FINISHED within minutes), `paused`, `finished`, `inactive`.

## Preconditions

1. The MCP is connected: `list_ab_tests` is in the tool list. If the MCP tools are missing, tell the user to run `/mcp` and log in to `plugin:eitri-coding:eitri-manager`.
2. **Roles.** Any member of the organization can read tests, plan and evaluate. Creating, editing and finishing need the **ADMIN or ORG_ADMIN** role in that organization; manager-api decides. A 403 means the user lacks that role: say so, and don't ask them to reconnect or retry.
3. To build the variant: the mini-app's repo, the Eitri CLI and a working login (`eitri workspace list` exits 0; otherwise the user runs `! eitri login`), as in `create-app` Phase 0.

## Tools

| Tool | Writes | Answers / does |
|---|---|---|
| `list_ab_tests` | — | Tests by `organizationId`, `applicationId`, `eitriAppId`, `environmentId`, `status`, with the derived state, dates, days served and split. |
| `get_ab_test` | — | One test: state, split (revision, version, name, theme, metadata), history, the control and whether it is a variant, `testHash`. |
| `plan_ab_test` | — | Users per arm and days needed, from `baselineConversionRate`, `minimumDetectableLift`, `alpha`, `power`, `weights` (control first) and `dailyUsers`. `recommendedDays` rounds up to whole weeks (7 at least). |
| `create_ab_test` | yes | Creates the test (`applicationId`, `environmentId`, `eitriAppId`, `name`, `description`, `startAt`, `endAt`, `variants: [{ revisionId, weight, name?, metadata?, themeId? }]`). |
| `update_ab_test` | yes | Pause or resume (`status: "PAUSED" \| "ACTIVE"`), `name`, `description`, dates (`endAt: null` removes it), the whole `variants` list, or only `weights: { revisionId: weight }`. Sends only what changed. |
| `finish_ab_test` | yes | Ends the test for good. With `winnerRevisionId`, publishes the winner to the environment first (with its theme), then finishes; if that publish fails, the test keeps running. Without a winner, everyone goes back to the published revision. |
| `get_ab_test_report` | — | State, split, control and what else changed on the application during the test. For Eitri ADMIN accounts also errors per variant (logs by mini-app version, weighted against the control; 15 days kept) and app-level sales during vs before (7 days kept). Parts it can't read go to `unavailable`. |
| `evaluate_ab_test` | — | From the per-arm numbers **you** measured (`variants: [{ revisionId, users, conversions, revenue? }]`, plus `abTestId`): conversion, lift, 95% interval, p-value, probability to beat the control, revenue per user, sample-ratio check and a `recommendation.decision`. |
| `get_change_timeline` | — | With `sources: ["ab-test"]`: when tests were created, started, paused, resumed, re-split or finished, and by whom. |

Ids come from `list_my_applications`, `list_environments`, `list_eitri_apps`, `list_revisions` and `list_published_revisions`.

**Every write is two-step.** Call it without `confirm` for a preview, show the preview to the user, and call again with `confirm: true` only after they approve that preview. `update_ab_test` and `finish_ab_test` also need `expectedTestHash` set to the preview's `baseTestHash`; if the test changed in between, nothing is written and a fresh preview comes back: show it again. An environment whose name matches the production pattern also needs `allowProduction: true`.

**The backend does not measure conversion per variant.** Conversions come from the app's own analytics, split by the mini-app version (step 3). Without that tagging, the test can't be decided.

## Rules

- **Approval for every write.** Never call `create_ab_test`, `update_ab_test` or `finish_ab_test` with `confirm: true` before the user approved that exact preview. Production needs its own explicit approval, even after the development test was approved.
- **Development first.** Create the test in a development environment and check every variant in Eitri Play before production.
- **One test per mini-app and environment.** `list_ab_tests` with `eitriAppId`, `environmentId` and `status: ["ACTIVE"]` before creating; finish or pause the other one first, with approval.
- **One change per test.** A variant that changes the layout, the copy and the price display at once can win without telling you which change mattered.
- **Write the decision rule before starting**, and stick to it: no stopping at the first significant peek, no changing the split mid-test, no switching to another metric because the primary one didn't move.
- **Say what the data can't show.** Low traffic, a short test, a broken split, untagged events, other changes during the test: name them in the report instead of presenting a weak result as a win.

## Playbook

### 1. Hypothesis and decision rule

Before any code, agree with the user and write down (it becomes the test's `description`):

- **The change:** one thing, on one screen of one mini-app ("a sticky buy button on the PDP").
- **Primary metric:** one yes/no per user who reached the tested screen, e.g. add-to-cart rate on the PDP, checkout completion, home → PDP click-through.
- **Guardrails:** metrics that must not get worse: errors per variant (the report gives them), revenue per user, order value, crashes.
- **Baseline and minimum lift:** the primary metric's current rate (from the analytics) and the smallest relative lift worth shipping (+5%, +10%).
- **Decision rule:** "Ship B if its add-to-cart rate is higher at alpha 0.05 after the planned sample, with no guardrail worse; otherwise keep A."

Then resolve the ids (application, environments, mini-app) and check for tests already on that mini-app (`list_ab_tests` with `eitriAppId`).

### 2. The control and the variant revision

1. **Control:** `list_published_revisions` for the environment; the mini-app's row is the control (its revision and `version`).
2. **Variant code:** start from the code of that published version (its git tag or commit), not from unreleased work on `main`, so the change under test is the only difference. Follow `eitri-specialist`'s rules (Luminus components, Bifrost, runtime safety). Run it locally (`eitri start`, `eitri-device`).
3. **Push without publishing.** Bump `version` in `eitri-app.conf.js` (every arm needs its own version, which is also how the analytics tell them apart), then:
   ```bash
   eitri push-version -m "ab: <hypothesis>" -y
   ```
   (`--shared` for a shared mini-app.) Find the new revision with `list_revisions`. Don't call `publish_revision`: the test promotes the variant to the environment itself, and publishing it would make it the control.

### 3. Tag the analytics with the mini-app version

Each arm runs a different revision, so the version the mini-app reports is its arm:

```js
import Eitri from 'eitri-bifrost'

const { eitriAppData } = await Eitri.getConfigs() // { slug, version } of the running mini-app
```

`Eitri.getConfigs()` resolves to `AppConfigs`: `eitriAppData` (`slug`, `version`) and `applicationData` (`env`, `platform`, `version`, `eitriVersion`, `safeAreaInsets`). `Eitri.getInitializationInfos()` is different: it returns the parameters the mini-app was opened with, not its version.

Add `eitriAppData.slug` and `eitriAppData.version` as parameters of the events the decision needs, in the app's existing tracking code (in Eitri Shopping apps usually a tracking service in the shared mini-app):

- **Exposure:** an event when the user reaches the tested screen (this is who counts as "users").
- **Conversion:** the primary metric's event (add to cart, purchase), and the guardrails' (revenue).

Use whatever analytics the app already sends to. Bifrost's `Eitri.tracking` exposes `GA` (`init(trackingId)` resolves to `gtag`), `clarity` (`init(projectId)`) and `dataDog` (`init(config)`, `getInstance()`); check the typedoc (`https://cdn.83io.com.br/library/eitri-bifrost/doc/5.1.0/classes/_internal_.Tracking.html`) before wiring a new one. The control needs the tag too: if the published revision doesn't send the version yet, ship the tagging as a new control revision first (push, publish with approval) and only then build the variant on top of it.

### 4. Plan

`plan_ab_test` with `baselineConversionRate`, `minimumDetectableLift`, `weights: [50, 50]` (the control first) and `dailyUsers` reaching the tested screen. Read `requiredUsers` per arm and `recommendedDays`; set `endAt` to `startAt` + `recommendedDays`. If the days needed are unrealistic (months), say so and offer a larger minimum lift, a screen with more traffic or a metric closer to the change. Weights must be integers above 0 summing to at most 100; use exactly 100 (below 100, what the native app does with the rest is not confirmed).

### 5. Development first

1. `create_ab_test` in a development environment (e.g. `dev`) with the control and the variant as variants, `name`, `description` (the hypothesis and decision rule), `endAt`. The control here is the **development** environment's published revision, which may differ from production's: read the preview's `control` and `warnings`. Show the preview; create only after approval.
2. Check both arms in **Eitri Play** (log in → organization → app → the development environment) with the `eitri-device` skill: reopen the mini-app until both versions show up, and confirm the exposure and conversion events carry `eitriAppData.version`. A variant that doesn't load or render is a stop.
3. Report back what was checked before going to production.

### 6. Production

1. `create_ab_test` without `confirm` for the production environment, with `allowProduction: true`, the production control (`list_published_revisions` there) and the variant, weights summing to 100, `startAt` (or now) and `endAt` from the plan.
2. Show the whole preview: environment, split, control, when users start getting it, warnings. Create only after the user explicitly approves production.
3. Finish the development test (`finish_ab_test` without a winner, preview first): the logs carry no environment, so development traffic on the same version would mix into the production error figures.

### 7. While it runs

- `get_ab_test_report` (once a day is plenty): days served, errors per variant against the control, other changes on the application during the test (publishes of other mini-apps, config edits, themes), sales during vs before.
- **A variant erring clearly more than the control, or breaking a flow:** propose pausing with `update_ab_test` `status: "PAUSED"` (preview → approval → confirm with `expectedTestHash`). Pausing sends everyone back to the published revision; resuming is `status: "ACTIVE"`.
- **Don't decide early.** Interim numbers swing; the decision waits for the planned users and at least a full week. Don't re-weigh or swap variants mid-test: results then mix two allocations and the sample-ratio check is skipped. If the split was wrong, finish and start a new test.
- Other changes during the test (a new home, a promo, a config edit) hit both arms but can change the baseline: note them in the report.

### 8. Evaluate

When the planned sample is in (or `endAt` passed), get each arm's **unique users who reached the tested screen** and **how many of them converted** (each user once), plus revenue if it is a guardrail, from the analytics, split by `eitriAppData.version`. Then `evaluate_ab_test` with `abTestId`, `variants: [{ revisionId, users, conversions, revenue? }]` for every arm (the control included), the `alpha` and `minimumDetectableLift` from the plan.

Read `recommendation.decision`:

| Decision | Meaning | Next |
|---|---|---|
| `invalid_srm` | The users per arm don't match the weights (sample-ratio mismatch). The arms aren't comparable. | Find the cause before trusting anything: events not tagged in one arm, a variant failing to load, the split changed. Don't pick a winner. |
| `keep_running` | Not enough users (or less than 7 days) to decide. | Keep it running to the planned sample; extend `endAt` with approval if needed. |
| `winner` | A variant converts better than the control at the planned alpha. | Check the guardrails, then finish with that `winnerRevisionId`. |
| `variant_worse` | A variant converts significantly worse. | Finish without a winner (or pause it now). |
| `no_detectable_effect` | Enough users, no difference of the planned size. | Finish without a winner; the change doesn't move the metric by that much. |

Report the rates, lift, 95% interval, p-value and probability to beat the control. Revenue per user is a point estimate only: no interval, so don't call it significant.

### 9. Finish and record

1. `finish_ab_test` without `confirm`: with `winnerRevisionId` for a winner (it publishes the winner first), without for anything else. Show the preview (steps, what gets published, irreversible), add `message` for the publish note, and confirm with `expectedTestHash` after approval (`allowProduction: true` in production).
2. Record the learning: `update_ab_test` can't edit a finished test, so set the `description` (hypothesis, result, decision, numbers) **before** finishing, in its own preview → approval → confirm. Merge the winner's code into the repo's main line, or drop the variant branch.

## Answering status questions

"How is the test going?" / "como está o teste A/B?": `list_ab_tests` (by application or mini-app) → `get_ab_test` → `get_ab_test_report`. Answer with the state, days served against the plan, the split and the control, errors per variant, other changes during the test, and what is still missing to decide (usually the conversion numbers from the analytics). Don't call a winner from the report: it has no conversion per variant.

## Report

- **Test:** name, mini-app, environment, state, dates, split, control.
- **Hypothesis and rule:** as written before the start.
- **Result:** users and conversions per arm, conversion rates, lift, 95% interval, p-value, probability to beat the control, sample-ratio check, guardrails.
- **Decision:** what was published (or not), and when.
- **Limits:** what the data can't show (small sample, other changes, untagged events, assignment not confirmed as sticky per user, the report's sales being app-level).
