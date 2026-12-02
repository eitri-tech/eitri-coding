---
name: eitri-version-bump
description: >-
  Semver bump reminder and automation for Eitri projects. ALWAYS activate
  when finishing any coding task in an Eitri project — remind the user to
  increment the version in eitri-app.conf.js (patch or minor) and offer to
  run the bump through the Node script. Also activate BEFORE creating or
  updating a pull request (or committing to one) in an Eitri project, and
  whenever the user mentions "bump", "version", "versão", "push-version",
  "deploy", "publish", "publicar", "pull request" or "PR" in the context
  of an Eitri-App.
---

# Eitri Version Bump

## When to activate

**When finishing any coding task** in an Eitri project (detected by
`eitri-app.conf.js` or `app-config.yaml`), this skill must be invoked to
remind the developer to bump the version.

**Before creating or updating a pull request** in an Eitri project, check
whether the top-level `version` of each changed app's `eitri-app.conf.js`
has already been incremented relative to the PR's base branch. This is the
moment the bump is most often forgotten, because the code is already
written and nothing else triggers the reminder. If the version did not
change, run the flow below **before** opening the PR; if it did, just
confirm the version to the user. A version another branch (such as
`develop`) already published counts as taken: bump past it.

Skip the check for a PR that only promotes an already versioned branch
(for example `develop` → `main` in projects whose CI republishes on
`main` without a new `push-version`). When unsure, read the project's
release rules: `AGENTS.md` / `CLAUDE.md`, `check_and_push.js`,
`.github/workflows/` and `bitbucket-pipelines.yml`. They win over this
skill.

## Who publishes

Find out before reminding. Search the workspace's `.github/workflows/`
and `bitbucket-pipelines.yml` for `push-version` or `check_and_push`.

- **CI publishes** (most Eitri Shopping workspaces). A GitHub Action runs
  `eitri push-version` when a PR is merged into `main` (on
  `pull_request` closed and merged, or on `push` to `main`), either
  directly or through `check_and_push.js`. It publishes only the apps
  whose `version` changed, or is greater than the one already published,
  and uses the conf's message. So the bump belongs **in the PR**: an app
  merged without one is silently not published. Never run `eitri
  push-version` yourself here, and do not tell the user to.
- **No release CI**. The developer runs `eitri push-version` by hand and
  the version must be bumped before it. Run it only when the user asks.

Also activate when the user mentions "bump", "version", "versão",
"push-version", "deploy", "publish", "publicar", "pull request" or "PR".

## Flow

1. **Read the current version** from `eitri-app.conf.js` and show it to
   the user:

   > 📦 **Current version:** `X.Y.Z` (in `eitri-app.conf.js`)

2. **Remind the user** why the bump matters, per *Who publishes*:

   - CI publishes:

     > ⚠️ **Version reminder:** bump the version in this PR. The GitHub
     > Action publishes on merge into `main` only the apps whose version
     > went up.

   - No release CI:

     > ⚠️ **Version reminder:** before running `eitri push-version`,
     > increment the version in `eitri-app.conf.js`.

3. **Ask for the bump type:**
   - **patch** (e.g. `1.2.3` → `1.2.4`) — fixes, visual tweaks, internal
     refactors
   - **minor** (e.g. `1.2.3` → `1.3.0`) — new feature, new view, new
     integration
   - **major** (e.g. `1.2.3` → `2.0.0`) — breaking changes, significant
     rewrite
   - **Not now** — the user will bump manually later

4. **Suggest a version message** based on the changes made in the task.
   The script writes it to the conf file's existing message field
   (`versionMessage` or `messageVersion`, whichever the file already has)
   and adds `versionMessage` when there is none. Keep it to one line with
   no `'` or `"`: several CI scripts pass it to `eitri push-version -m
   '<message>'` in a shell command or extract it with `sed`, and a quote
   breaks the publish. The script warns when it sees one.
   The message is **mandatory** — every bump must have a description. It
   should be short and descriptive (one line). Examples:

   - `"Fix shipping cost calculation at checkout"`
   - `"New product detail screen"`
   - `"Refactor authentication providers"`

   Present the suggestion and ask whether the user wants to use it or
   edit it. **Do not proceed without a defined message.**

5. **Run the script** with the `--message` flag (always required):

   ```bash
   node "<SKILL_DIR>/scripts/bump_version.mjs" <patch|minor|major> <path/to/eitri-app.conf.js> --message "description of the changes"
   ```

   Replace `<SKILL_DIR>` with the absolute path of this skill's directory.
   Always pass the conf file path(s) explicitly. Without paths the script
   bumps every `eitri-app.conf.js` up to two levels deep, which in a
   workspace can include unrelated apps (old copies in a `backup/` folder,
   for example). It edits only the exported object's top-level `version`,
   never the `version` pins inside `eitri-app-dependencies`.

6. **If the user declines the bump**, respect that — they may want to do
   it manually later. Just confirm they are aware:

   > 👍 No problem. Remember to bump it before this PR is merged (CI
   > publishes) or before the next `eitri push-version` (no release CI).

## Rules

- **Never bump without asking.** Always offer and wait for explicit
  confirmation from the user.
- **The `versionMessage` is mandatory.** Every bump must include a message
  describing the changes. Never run the script without `--message`.
  Suggest a message based on what was done in the task.
- **If the task was trivial** (e.g. only read code, answered a question,
  changed no files), there is no need to remind.
- **In multi-app workspaces**, map each changed file to the nearest
  `eitri-app.conf.js` above it (not `app-config.yaml`, which may omit
  apps such as `-v2` copies; skip archive folders like `backup/`) and
  offer the bump for each changed app, passing all their conf files in one
  run.
- **A changed shared app** (`*-shared`) also needs its pin in the
  consuming apps' `eitri-app-dependencies` raised to the new version, and
  those consumers bumped too, when they use what changed. The script never
  edits pins: update them by hand, then include the consumers in the run.
- **Show the current version** before proposing the bump so the user has
  context.
- **After the bump**, show the new version and confirm the file was
  updated.
- **Reply in the user's language.** The quoted messages above are
  templates; translate them to the language the user is writing in.

## Script location

The Node script (no dependencies, `node --test` in `scripts/` runs its tests) lives at:
[bump_version.mjs](./scripts/bump_version.mjs)
