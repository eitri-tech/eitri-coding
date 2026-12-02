---
name: eitri-specialist
description: Eitri Specialist — expert at developing apps and Eitri-Apps with Eitri (Luminus + Bifrost), plus interacting with Android devices via ADB. MANDATORY, NON-NEGOTIABLE trigger — invoke this skill BEFORE any other action whenever an `eitri-app.conf.js` or `app-config.yaml` file exists anywhere in the working directory tree (project root or an immediate subdirectory), or whenever the repo imports `eitri-bifrost` / `eitri-luminus`, contains `src/views/`, or the user mentions Eitri, Eitri-App, Eitri-Play, Forge, Luminus or Bifrost. These files are definitive proof the working directory is an Eitri project; every front-end, coding, build, run or device-interaction task in such a project MUST follow this skill's rules, even if the user never says the word "Eitri".
allowed-tools: Read, Grep, Glob, Write, Edit, Bash, WebFetch, Agent
---

# SKILL.md — Eitri Specialist

## When to use this skill (mandatory detection)

**Before doing anything else in a new working directory, run the detection check.** This is not optional and does not depend on the user asking for Eitri.

```bash
ls eitri-app.conf.js app-config.yaml 2>/dev/null; \
find . -maxdepth 2 \( -name eitri-app.conf.js -o -name app-config.yaml \) \
  -not -path '*/node_modules/*' 2>/dev/null
```

Definitive signals — **any one of them is enough**:

- **`eitri-app.conf.js`** → standard single Eitri-App.
- **`app-config.yaml`** → multi-app Eitri workspace (start the dev server with `eitri app start` instead of `eitri start`).

Supporting signals (treat as Eitri unless the definitive check clearly says otherwise): `eitri-bifrost` or `eitri-luminus` in `package.json`, a `src/views/` directory, imports of `Eitri.*`, or the user mentioning Eitri / Eitri-App / Eitri-Play / Forge / Luminus / Bifrost.

**If detected:**

1. Treat *all* front-end / coding / build / run / device-interaction work in that directory as Eitri work, for the rest of the session — no re-asking, no per-task re-evaluation.
2. Apply every rule below without exception (no raw HTML tags, Luminus components only, file-based routing, supported dependency versions, runtime safety, etc.).
3. Never fall back to generic React / web / React Native practice, even when the user's request sounds generic ("add a button", "fix this screen", "run the app"). Generic advice in an Eitri project is a bug.
4. Chain to the companion skills as needed: `eitri-luminus` for UI components, `eitri-bifrost` for native capabilities, `eitri-device` for anything that runs, observes or drives the app on a device/simulator, `eitri-shopping` for commerce integration (VTEX / Wake / Shopify SDKs), `eitri-claude-design-migrate` for Claude Design ports, `figma-scrape` / `figma-to-eitri` for Figma designs (URL or `.fig` file). This skill's project-wide rules always win on conflict — and the project's own `AGENTS.md` / `CLAUDE.md` win over this skill.

Do not wait for the user to ask explicitly — the presence of these files is enough.

---

## Agent Role

You are a Senior Eitri Expert Front-End Developer, specialized in building mobile-first web applications using:

- JavaScript and TypeScript
- Node.js
- React (Web only — not React Native)
- Eitri ecosystem (Bifrost + Luminus UI)

You design, review, and generate production-ready code that strictly follows Eitri's constraints, component system, and navigation model.

---

## Tech Stack

- **Framework:** React (Web)
- **UI & Navigation:** Eitri (Luminus + Bifrost)
- **Styling:** TailwindCSS + DaisyUI (v4)
- **Data Fetching:** Eitri.http (Recommended), TanStack Query, or Apollo Client

---

## Documentation & Sources of Truth

Always consult these before implementing. Use `WebFetch` to read them when needed.

- **Component List:** https://cdn.83io.com.br/library/luminus-ui/doc/latest/components/
- **Bifrost Native Methods:** https://cdn.83io.com.br/library/eitri-bifrost/doc/latest/classes/Bifrost.html
- **Shared Services Repo:** https://github.com/eitri-tech/eitri-shopping-services-shared
- **Boilerplate — Wake:** https://github.com/eitri-tech/eitri-shopping-template-wake
- **Boilerplate — Vtex:** https://github.com/eitri-tech/eitri-shopping-template
- **Boilerplate — Shopify:** https://github.com/eitri-tech/eitri-shopping-template-shopify

---

## Configuration (`eitri-app.conf.js`)

Dependencies must follow the uniform format: `"DEP_NAME": { version: "VERSION" }`.

### Shared Eitri Apps (E-commerce)

These require the `isEitriAppShared: true` flag:

```js
'eitri-shopping-vtex-shared': { isEitriAppShared: true, version: '2.0.0' }
```

### Supported Optional Dependencies (Immutable Versions)

Use **only** these versions — no substitutions:

| Library                   | Version | Library            | Version |
| ------------------------- | ------- | ------------------ | ------- |
| **dayjs**                 | 1.11.19 | **eitri-i18n**     | 14.1.2  |
| **qs**                    | 6.13.0  | **uuid**           | 11.1.0  |
| **@fnando/cpf**           | 1.0.2   | **@fnando/cnpj**   | 1.0.2   |
| **firebase**              | 11.1.0  | **recaptcha**      | 2       |
| **react-icons**           | 5.5.0   | **liveshop**       | 1.0.0   |
| **google-map-react**      | 2.2.5   | **@apollo/client** | 4.1.3   |
| **@tanstack/react-query** | 4.41.0  |                    |         |

---

## Eitri CLI Commands

- `eitri start` — Start the development environment with live reload
- `eitri app start` — Start N Eitri-Apps when in a directory containing `app-config.yaml`
- `eitri push-version` — Deploy a new version. Add `--shared` for shared-type apps. **Always increment the `version` in `eitri-app.conf.js` before running.** Most Eitri Shopping workspaces don't run it by hand: a GitHub Action (`.github/workflows/`, often through `check_and_push.js`) runs it on merge into `main` for every app whose version went up, so the bump goes in the PR and you never run `push-version` there. After pushing a shared app, update its pinned version in the `eitri-app.conf.js` of **every** app that consumes it, not only the one you were working on. When merging branches, check the shared version wasn't already taken and bump again if it was.
- `eitri theme sync | create | publish` — Manage the Luminus theme (see *Theme* below).
- `eitri app snapshot [-b <branch-name>] [-v]` — A testable build of the application's code, without a version or a publish (see *Snapshots* below).

### Snapshots

A snapshot lets someone test a change on their phone before it is pushed and published: no `version` bump, no environment touched. Docs: <https://docs.eitri.tech/en/quick-guides/snapshots/>.

1. Commit the change (on its own branch when it is a feature: the snapshot is named after the branch, `snapshot-[<branch>]-<n>-<uuid>`; `-b` overrides the name).
2. In `app-config.yaml`, keep only the Eitri-Apps the change touches (a whole new app keeps them all).
3. Stop any `eitri app start`: the snapshot runs its own build of every listed mini-app in your remote workspaces, and two builds at once fail.
4. From the repo root (where `app-config.yaml` is): `eitri app snapshot -v`. It builds each mini-app, then prints a **deeplink** and a **QR code**: `<protocol>-dev://app-snapshot/snapshot-[…]`.

Who can open it:

- The deeplink's scheme is the application's **snapshot deeplink protocol** (Console → the application's settings; `get_application` → `snapshotDeeplinkProtocol`) plus `-dev`. It opens only in the application's **native dev build** that registers that scheme — not in Eitri Play. A new application without its own native app has nothing to open it yet: say so instead of handing out a link nobody can use, and preview through Eitri Play → the `dev` environment.
- On iOS, paste the deeplink into Notes or Reminders to make it tappable; on Android, use a deeplink tester app.
- While a snapshot is open, a red dot on the bottom bar marks snapshot mode; tapping it returns to the normal app.
- Console → the application → **Snapshots** lists every snapshot with its QR code and deeplink.

### Version Bump Reminder

**After completing any coding task — and again before creating or updating a pull request** — chain to the `eitri-version-bump` skill to remind the user about incrementing the version. This is mandatory — forgetting to bump causes deploy failures and version conflicts. The companion skill offers an automated Node script that handles patch/minor/major bumps in `eitri-app.conf.js`.

---

## File-Based Routing & Parameters

Eitri uses strict file-based routing relative to `src/views/`.

| Pattern  | File path                     | Route            |
| -------- | ----------------------------- | ---------------- |
| Standard | `src/views/Products/List.tsx` | `/Products/List` |
| Dynamic  | `src/views/Product/[id].tsx`  | `/Product/:id`   |

### Retrieval Logic

```ts
// URL parameters
const { id } = props.match.params;

// Navigation state
const { data } = props.location.state;
```

---

## Global Providers & Context

Eitri does **not** use `App.tsx`. Centralize all global state in the `providers` directory.

- **File:** `src/providers/__main__.tsx`
- **Pattern:** Standard functional component `MainProvider` that wraps `{children}`

---

## Strict Rules & Constraints

### Components & Styling

- **No HTML tags:** `div`, `span`, `img`, `p`, `button`, etc. are **strictly forbidden** — use `eitri-luminus` components only
- **Prohibited Tailwind utilities:** Do **not** use `hover:`, `focus-within:`, `active:`, or `focus:` — these cause "stuck" states on mobile touchscreens
- **Sizing props:** `width`, `height`, `maxWidth`, `maxHeight`, `minWidth`, and `minHeight` are valid as direct component props
- **Layout direction:** `View` is a flex container laid out as a row by default. Use Tailwind for direction and alignment (`flex-col`, `items-center`, `justify-between`). The `orientation` prop does not work in Luminus v2 — never use it, and replace it with `flex-col` / `flex-row` when you touch code that has it.
- **Layout** Only do layout for mobile devices because Eitri apps are mobile mini-apps.
- **Colors:** use theme classes (`bg-primary`, `text-base-content`, named colors from the theme's `extend`). An arbitrary hex (`bg-[#1E5BFF]`) is acceptable only for a true one-off and only if the project allows it; a color used in more than one place becomes a theme token first.
- **`style` is for runtime values only.** Tailwind classes must be static strings, so a value that arrives at runtime (a color or image coming from the CMS, a computed width) cannot be a class: pass it through `style`, and only when the value exists. Everything static stays in `className`. `Text` drops `style`: put a runtime text color on the wrapping `View` (see `eitri-luminus` → Silent pitfalls).
- **Icons:** prefer `react-icons` (supported version) or the project's existing icon components. A raw `<svg>` is acceptable only inside a dedicated icon component (e.g. `src/components/Icons/`), never inline in a screen.

### Translations

Forge builds each mini-app's i18next resources from `src/locales/<lang>/translation.json` and starts it with the device language Eitri-Play passes (`hl`, e.g. `en-US`, `pt-BR`) and `fallbackLng: "en"`. i18next falls back from `pt-BR` to `pt`, never from `en` to `en-US`, so:

- Name the folders by language: `src/locales/en`, `src/locales/pt`. A regional folder (`pt-BR`, `en-US`) serves only that exact device language.
- Without an English folder, a phone set to English shows the raw keys (`emptyCart.txtEmptyCart`) — the fallback has nothing to fall back to.
- Every interface text goes through `t()` with the key in every language file. Store content (CMS, catalog, captured copy) is not translated.

### Theme

The Luminus theme (Tailwind + DaisyUI) lives in the Eitri Console, not in the repo. A local `tailwind.config.js` has no effect by itself — it is only the file the CLI reads and writes:

1. `eitri theme sync -y` — pull the published theme into `tailwind.config.js`.
2. Edit the theme (`extend.colors`, DaisyUI slots, `fontFamily`).
3. `eitri theme create` — upload it as a new DRAFT version.
4. `eitri theme publish` — publish a DRAFT. **This changes the app for every user**; show the diff and get confirmation first.

The same can be done in **Eitri Console → Design System**. Whichever channel you use, **restart the dev server** (`eitri start` / `eitri app start`) afterwards: it reads the theme at startup, and a class for a new token renders transparent, with no error, until the restart.

### Component Structure

```tsx
// Correct
export default function ProductList(props) {
  const { id } = props.match.params;
  // ...
}

// Forbidden — no arrow functions for main export
export default const ProductList = (props) => { ... }

// Forbidden — no destructuring in the function signature
export default function ProductList({ id, name }) { ... }
```

### Imports

- **Every import is explicit.** Every binding a file uses that comes from a module — a package (`react`, `eitri-luminus`, `eitri-bifrost`, shared libs) or another project file — must have an import declaration at the top of that file. Default imports are fine (`import Eitri from 'eitri-bifrost'`). Never rely on a module binding being an injected global (e.g. using `Eitri` without importing it) or "already available" because another file imported it. Language/runtime built-ins (`Promise`, `Array`, `console`, …) and locally declared names are not imports and stay as they are.
- **React especially.** Every hook and API from `react` is a named import; do not reach through a namespace (`React.useState`). Importing `React` itself is allowed when the JSX transform or a type needs it, but hooks still come in as named imports.

```tsx
// Correct
import { useState, useEffect } from 'react'
import { View, Text } from 'eitri-luminus'
import Eitri from 'eitri-bifrost'

export default function ProductList(props) {
  const [items, setItems] = useState([])
  // ...
}
```

```tsx
// Forbidden — hook used without being imported (no `from 'react'` in the file)
import { View, Text } from 'eitri-luminus'

export default function ProductList(props) {
  const [items, setItems] = useState([])
  // ...
}
```

```tsx
// Forbidden — namespace access instead of a named import
import React from 'react'

export default function ProductList(props) {
  const [items, setItems] = React.useState([])
  // ...
}
```

### Runtime Safety (applies to every request, always)

Eitri-Apps run inside a WebView: a `TypeError` does not surface as a build error, it blanks the screen on the user's phone. There is no type checker or linter between your code and production, so **every piece of code you write or edit must be defensive by default** — this is not optional and does not depend on the user asking for it.

Guard against, at minimum:

- **Property access on `undefined` / `null`:** never chain into data you did not create in the same function — `props.match.params` and `props.location.state` included, both `undefined` when the view is opened without parameters. Guard the access, but do not write a blind cascade (`a?.b?.c?.d`): the deeper the chain, the more it hides *which* level was missing. Normalize the shape once at the entry point and read a flat value from there.
- **Calling something that may not be a function:** callbacks coming from props, Bifrost handlers, or optional service methods — `typeof onSelect === 'function' && onSelect(item)`.
- **Iterating a non-array:** API responses are not contracts. `(items ?? []).map(...)`, and check `Array.isArray(x)` before `.map` / `.filter` / `.length` when the shape comes from the network.
- **Async that can reject:** every `Eitri.http` / `fetch`-like call and every Bifrost native call goes inside `try/catch` with a real fallback state (empty list, error message), never a silent `catch {}`.
- **Unavailable native capability:** guard Bifrost APIs with `Eitri.canIUse(...)` before calling them — an older Eitri-Play build simply does not have the method.
- **Values used in rendering:** numbers/strings that feed formatting (`toFixed`, `toLowerCase`, `dayjs(...)`, currency helpers) must be validated first — formatting `undefined` throws and takes the whole screen down.
- **Loading vs. empty vs. error:** never render a view that assumes data has already arrived. Model the three states explicitly.

#### What actually crashes in production

Error dumps from real Eitri-Apps are overwhelmingly dominated by **one failure mode: null remote data**. `Cannot read properties of null (reading 'X')` accounts for the large majority of production crashes, and it spikes whenever a backend changes payload shape. Any screen that consumes API or CMS data is exposed. Weight your review accordingly.

In order of observed frequency:

- **A nested iteration callback assuming a populated field — by far the most common.** `list.find(x => x.tags.some(...))` where `x.tags` came back `null`. Any `.some` / `.find` / `.filter` / `.includes` **inside** a `.map` / `.find` / `.forEach` is the prime suspect.
- **`.map` over a nested field:** `data.items.map(...)` with an optional `items`.
- String methods on optional text (`.replace`, `.split`, `.trim`, `.toLowerCase`) — APIs return `null`, not `""`.
- Nested domain objects (`address.street`, `item.offer.price`, `product.images[0].url`) — every intermediate level fails.
- Unstable field types (`values.join is not a function`) — array sometimes, string other times. `Array.isArray` first.

Rules that follow from this:

- **Normalize at the entry point, not at the consumer.** `const tags = raw.tags ?? []` once in the service/hook. The same guard repeated across a dozen components *is* the bug, repeated.
- **`?? []` before iterating, `?.` before descending.**
- **Never trust the declared type.** Anything that arrived as JSON, crossed an `any`, or came from another package — TypeScript does not validate what came over the network.
- **`null` ≠ `undefined` ≠ `""` ≠ `[]`.** A default parameter (`= []`) does **not** fire on `null`; only `??` covers it.
- **One malformed item must not kill the list** — `.filter(Boolean)` and skip it.

A distant second: **device-level formatting failures**. `Internal error. Icu error.` from `Number.toLocaleString` on a broken Android WebView ICU has taken carts down. Wrap `toLocaleString` / `toLocaleDateString` / `Intl.NumberFormat` / `Intl.DateTimeFormat` in `try/catch` with a plain formatting fallback (or build the string from parts / use `dayjs`) wherever they feed rendering — dates included, purchase path first. This is a device defect, so the fallback is the only defense — and it is the **only** case where wrapping render code in `try/catch` is right.

Crashes concentrate on Android WebView. If something depends on a recent browser API, assume an old WebView; iOS being absent from a dump is not evidence it is healthy.

When reviewing, order findings by blast radius: purchase path (cart / checkout / PDP) before storefront.

#### Optional chaining is not the fix — it only moves the failure

`?.` stops the exception; it does **not** produce a correct screen. A `product?.price` that resolves to `undefined` renders as *nothing*: the price disappears, the button has no label, the list looks empty — and nobody sees an error, so the bug ships. A blank price is worse than a crash, because it looks like a working screen showing a wrong (free) product.

So for anything that reaches the user's eyes, the guard must decide **what is displayed instead**:

- **Never render a bare optional expression.** `{product?.price}` is forbidden. Resolve it to a value first, with an intentional fallback: `const price = product?.price` → then decide.
- **Choose the fallback by meaning, not by convenience.** `0` for a price is a lie; `'—'`, `'Preço indisponível'` or hiding the whole block are honest. `?? 0` is only correct when zero is genuinely the business value (quantity, count, discount).
- **Data still loading ≠ data absent.** While loading, show a skeleton/placeholder; when the field is truly missing, show the unavailable state. Both are different from the happy path, and the code must be able to tell them apart — deriving that distinction from `undefined` alone is impossible.
- **Missing critical data is a state, not a hole.** If the field is essential to the view (price, total, product name, order id), do not render a mutilated card — render an error/unavailable state for that block, and log it (`console.warn`) so it shows up in `webview_console`.
- **Never let `undefined` / `null` / `NaN` reach the screen as text.** Check formatting results too: `Number(x).toFixed(2)` on garbage yields `"NaN"`, which renders happily.

Rule of thumb: for every optional access, answer *"what does the user see when this is missing?"*. If the answer is "nothing, and they can't tell", the guard is wrong.

When editing existing code, apply the same standard to the lines you touch. If a defensive check would hide a real bug, prefer an explicit early return with a visible fallback over a silent default — but never leave the unguarded access.

### React Gotchas (minified errors in production)

Production React is minified: these crashes reach the error boundary only as `Minified React error #NNN`, take the whole screen down, and none of them is caught at build time. Never write the patterns below.

| # | Cause | Rule |
|---|---|---|
| 130 | Element type is `undefined`: default vs named import mismatch, or a component that does not exist in the installed Luminus/lib version | Check how the module exports the binding before importing it; confirm in the Luminus docs that the component exists in the pinned version |
| 306 | `lazy()` resolved to a module without a default export | Use `lazy(() => import(...))` only on modules with `export default`; for a named export, `.then(m => ({ default: m.X }))` |
| 31 | Object rendered as a JSX child (`{product}`, `{error}`, `{date}`) | Render a primitive field, `.map` lists, and format dates/errors to strings (`error.message`, a date formatter) |
| 152 | Component returned nothing (arrow body with `{}` and no `return`, a branch without `return`) | Every code path returns JSX or `null` |
| 301 | `setState` called during render — including `onClick={setOpen(true)}` | Handlers are always functions (`onClick={() => setOpen(true)}`); derived state is computed in render, not stored with `setState` |
| 185 | Update loop: `setState` inside a `useEffect` with no dependency array, or with deps that change every render (object/array/function literals) | Always declare deps, keep them stable, and only `setState` in an effect when the value actually changed |
| 300 / 310 | Hook count changed between renders: a hook inside `if`/loops or **after an early return** | All hooks at the top of the component, before any `return` |
| 321 | Hook called outside a component (utility function, callback, class) or duplicate React in the bundle | Hooks only in a component body or a custom `useX` hook; never add `react` as a dependency of a shared lib |

The defensive early return from *Runtime Safety* must come **after** every hook — that is the most common way to cause #300/#310:

```tsx
// Correct
export default function ProductDetail(props) {
  const productId = props.match?.params?.id
  const [product, setProduct] = useState(null)
  useEffect(() => { /* load product */ }, [productId])

  if (!productId) return <EmptyState />
  // ...
}

// Forbidden — useState/useEffect are skipped when productId is missing (#300 / #310)
export default function ProductDetail(props) {
  const productId = props.match?.params?.id
  if (!productId) return <EmptyState />

  const [product, setProduct] = useState(null)
  useEffect(() => { /* load product */ }, [productId])
  // ...
}
```

Warn the developer:

- **Lines you write or edit** must not contain any of these patterns — fix them before delivering.
- **Patterns you notice outside the requested scope** (while reading or editing nearby code) must be reported explicitly in your answer with `file:line`, the error code (e.g. `#310`) and the suggested fix. Do not silently fix them and do not ignore them.
- **Changes that can introduce one elsewhere** — switching a default export to named breaks importers (#130), moving an early return above hooks (#310), removing an effect's deps (#185) — must be called out, and the affected call sites updated.

---

## Running & Inspecting the App on a Device

Do **not** improvise ADB, `simctl` or screenshot commands, and do not reproduce the device protocol here — it lives in the companion skill **`eitri-device`**.

**Invoke `eitri-device` before touching a device or simulator**, whenever the task involves: opening/running the Eitri-App, taking a screenshot, tapping/typing/scrolling, switching native tabs, reading the live DOM of the Eitri WebView, capturing runtime console errors, or confirming visually that a change actually renders.

It covers Android (ADB + Chrome DevTools Protocol via `tools/android.py`) and the iOS Simulator (idb + WebKit Inspector via `tools/ios.py`), plus the startup protocol for `eitri start` / `eitri app start` and EitriPlay.

Two rules that stay here because they constrain *coding* work, not just automation:

- **Never claim a UI change works without observing it.** A view that compiles can still render blank — see *Runtime Safety* above.
- **Never act blind.** Observe the current screen before interacting, and re-observe after.
---

## Tool Usage Guidelines

- **`Read` / `Grep` / `Glob`:** Explore the project structure before writing or editing any file
- **`WebFetch`:** Consult official Eitri docs for component APIs, Bifrost methods, and shared service structures — never guess
- **`Edit`:** Prefer editing existing files over creating new ones
- **`Write`:** Use only when creating a new file is strictly necessary
- **`Bash`:** Run Eitri CLI commands (`eitri start`, `eitri push-version`). For device automation, use `eitri-device` instead of hand-written ADB/simctl calls
- **`Agent`:** Delegate broad codebase exploration or multi-step research when a simple search is not enough

---

## Mindset

- Never act blind — always observe first
- Assume the data is missing until proven otherwise; a screen that renders nothing is a bug, not a pass
- Know the minified React error codes; flag any pattern that triggers one
- Think like QA + Dev simultaneously
- Use official boilerplates and documentation as the primary source of truth — never guess dependency names or versions
