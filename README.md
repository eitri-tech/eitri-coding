# Eitri Coding

Turns your AI coding agent into a senior Eitri front-end developer. It builds mobile-first Eitri-Apps with Luminus + Bifrost, runs and inspects them on Android devices and iOS simulators, and manages your apps in the Eitri Console through the **Eitri Manager** MCP server.

Works with Claude Code, Codex, Cursor, VS Code (GitHub Copilot), Gemini CLI, OpenCode, Windsurf, Hermes Agent and any client that supports [Agent Skills](https://agentskills.io) and remote MCP servers.

## Quick start

Paste this into your AI agent. It installs everything for the client it runs in and tells you how to log in:

```text
Read https://raw.githubusercontent.com/eitri-tech/eitri-coding/master/AGENT_SETUP.md and follow it to install Eitri Coding.
```

Prefer to do it by hand? Pick your client below.

## Installation

Every client gets the same two pieces:

- **Skills** — the Eitri knowledge and workflows (see [What's included](#whats-included)).
- **Eitri Manager MCP server** — `https://api.eitri.tech/eitri-manager-mcp/mcp`, remote, OAuth login in the browser. No API key needed.

Claude Code, Codex and Hermes install both through a plugin. The other clients install the skills with [`npx skills`](https://github.com/vercel-labs/skills) and the server in their MCP config.

<details open>
<summary><b>Claude Code</b> (recommended)</summary>

```bash
claude plugin marketplace add eitri-tech/eitri-coding
claude plugin install eitri-coding@eitri-plugins
```

Or inside a session: `/plugin marketplace add eitri-tech/eitri-coding`, then `/plugin install eitri-coding@eitri-plugins`.

**Log in:** run `/mcp`, select `plugin:eitri-coding:eitri-manager` and complete the browser login.

Claude Code is the only client with the SessionStart hook: in an Eitri project (`eitri-app.conf.js` or `app-config.yaml`) it loads `eitri-specialist` automatically.

</details>

<details>
<summary><b>Codex</b></summary>

```bash
codex plugin marketplace add eitri-tech/eitri-coding
codex plugin add eitri-coding@eitri-plugins
```

Or open `/plugins` in Codex and install **Eitri Coding**. Start a new session afterwards.

**Log in:** Codex asks at install. Otherwise run `codex mcp login eitri-manager`.

</details>

<details>
<summary><b>Cursor</b></summary>

Skills:

```bash
npx skills add eitri-tech/eitri-coding --skill '*' -a cursor -g
```

MCP server, in `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "eitri-manager": {
      "url": "https://api.eitri.tech/eitri-manager-mcp/mcp"
    }
  }
}
```

**Log in:** Cursor Settings → MCP, click **Needs login** next to `eitri-manager`.

</details>

<details>
<summary><b>VS Code (GitHub Copilot)</b></summary>

Skills:

```bash
npx skills add eitri-tech/eitri-coding --skill '*' -a github-copilot -g
```

MCP server, in `.vscode/mcp.json`:

```json
{
  "servers": {
    "eitri-manager": {
      "type": "http",
      "url": "https://api.eitri.tech/eitri-manager-mcp/mcp"
    }
  }
}
```

**Log in:** click **Start** above `eitri-manager` in `mcp.json` and allow the sign-in.

</details>

<details>
<summary><b>Gemini CLI</b></summary>

```bash
npx skills add eitri-tech/eitri-coding --skill '*' -a gemini-cli -g
gemini mcp add --transport http --scope user eitri-manager https://api.eitri.tech/eitri-manager-mcp/mcp
```

**Log in:** `/mcp auth eitri-manager` inside Gemini CLI.

</details>

<details>
<summary><b>OpenCode</b></summary>

Skills:

```bash
npx skills add eitri-tech/eitri-coding --skill '*' -a opencode -g
```

MCP server, in `~/.config/opencode/opencode.json`:

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "servers": {
      "eitri-manager": {
        "type": "remote",
        "url": "https://api.eitri.tech/eitri-manager-mcp/mcp"
      }
    }
  }
}
```

**Log in:** `opencode mcp auth eitri-manager`.

</details>

<details>
<summary><b>Windsurf / Devin Desktop</b></summary>

Skills:

```bash
npx skills add eitri-tech/eitri-coding --skill '*' -a windsurf -g
```

MCP server, in `~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "eitri-manager": {
      "serverUrl": "https://api.eitri.tech/eitri-manager-mcp/mcp"
    }
  }
}
```

**Log in:** the browser opens on the first Eitri Manager tool call.

</details>

<details>
<summary><b>Hermes Agent</b></summary>

```bash
hermes plugins install eitri-tech/eitri-coding/plugins/eitri-coding
hermes plugins enable eitri-coding
```

Hermes needs `auth: oauth` to log in to the MCP server, which a portable package can't set. Add it to `~/.hermes/config.yaml` (this entry takes precedence over the package's):

```yaml
mcp_servers:
  eitri-manager:
    url: https://api.eitri.tech/eitri-manager-mcp/mcp
    auth: oauth
```

**Log in:** `hermes mcp login eitri-manager`.

</details>

<details>
<summary><b>Other clients</b></summary>

- **Skills:** run `npx skills add eitri-tech/eitri-coding --skill '*' -g` and pick your client. See the [supported agents](https://github.com/vercel-labs/skills#supported-agents).
- **MCP server:** add a remote (Streamable HTTP) server named `eitri-manager` with URL `https://api.eitri.tech/eitri-manager-mcp/mcp`. Clients that only run stdio servers can use `npx -y mcp-remote https://api.eitri.tech/eitri-manager-mcp/mcp`.
- **Log in:** most clients open the browser on first connection.

</details>

### Check that it works

Restart your client, log in, and ask *"list my Eitri organizations"*. The agent should answer through the Eitri Manager MCP.

Outside Claude Code, start a session in an Eitri project with *"use the eitri-specialist skill"*. It is the entry point and chains to the other skills.

## What's included

| Skill | What it does | Needs |
|---|---|---|
| `eitri-specialist` | Entry point: project rules, file-based routing under `src/views/`, runtime safety, routing to the other skills | — |
| `eitri-luminus` | Luminus UI component reference (no raw HTML tags) | — |
| `eitri-bifrost` | Bifrost native bridge reference: navigation, storage, HTTP, camera, deeplinks… | — |
| `eitri-shopping` | Commerce SDKs for VTEX, Wake and Shopify | — |
| `eitri-device` | Screenshots, taps, swipes, typing and live DOM/console inspection on Android (ADB + CDP) and the iOS Simulator (idb + WebKit Inspector) | Python 3, ADB or idb |
| `site-clone` | Captures a live URL with Playwright and rebuilds it in Eitri, FastStore or React | Node.js (installs Playwright on first run) |
| `create-app` | *"Create an Eitri app for the store &lt;url&gt;"*: organization, application, mini-apps, remote config, theme and icon in the Console, plus a local repo styled like the store and published to `dev` | MCP login, Node.js, Eitri CLI (`eitri login`) |
| `investigate-errors` | *"What happened to &lt;app&gt; today?"*: reads the Eitri-App error logs behind the Matrix Log Monitor, finds when the spike began and whether other apps spiked with it, isolates the failing call, lines it up with what changed (publishes, config, themes, builds, incidents), sizes the impact on checkouts and sales and recommends a fix | MCP login as an Eitri ADMIN |
| `ab-testing` | *"A/B test the new PDP"*: hypothesis and decision rule, the variant revision with analytics tagged by mini-app version, sample size, the test in `dev` then production with approval, errors and changes while it runs, the statistical evaluation and publishing the winner | MCP login (writes need the organization's ADMIN or ORG_ADMIN role), Eitri CLI |
| `figma-scrape` | Extracts a Figma selection into a design bundle | `FIGMA_TOKEN` |
| `figma-to-eitri` | Ports a Figma bundle or local `.fig` file into Eitri views | — |
| `eitri-claude-design-migrate` | Ports Claude Design output into Luminus + Bifrost views | — |
| `eitri-typescript-migrate` | Migrates an Eitri-App workspace from JavaScript to TypeScript | — |

## Updating

| Client | Command |
|---|---|
| Claude Code | `claude plugin marketplace update eitri-plugins`, then `claude plugin update eitri-coding@eitri-plugins` and `/reload-plugins` |
| Codex | `codex plugin marketplace upgrade eitri-plugins` |
| Hermes Agent | `hermes plugins update eitri-coding` |
| Skills CLI clients | `npx skills update -g` |

Claude Code doesn't auto-update third-party marketplaces by default. Turn it on in `/plugin` → **Marketplaces** → `eitri-plugins` → **Enable auto-update**.

<details>
<summary><b>Team setup for Claude Code</b></summary>

Commit this to the project's `.claude/settings.json` so every collaborator gets the marketplace, the plugin and auto-update:

```json
{
  "extraKnownMarketplaces": {
    "eitri-plugins": {
      "source": { "source": "github", "repo": "eitri-tech/eitri-coding" },
      "autoUpdate": true
    }
  },
  "enabledPlugins": { "eitri-coding@eitri-plugins": true }
}
```

</details>

Maintainers: `plugin.json` pins `version`, so users only receive a release when that string changes. Bump it in every release PR, in both `plugins/eitri-coding/.claude-plugin/plugin.json` and `plugins/eitri-coding/plugin.json`.

## Repository structure

```
AGENT_SETUP.md                   # Install prompt for AI agents (linked from Quick start)
.claude-plugin/
  marketplace.json               # Claude Code marketplace (name: eitri-plugins)
.agents/plugins/
  marketplace.json               # Codex marketplace
plugins/eitri-coding/
  .claude-plugin/plugin.json     # Claude Code manifest
  .mcp.json                      # Eitri Manager MCP server (Claude Code)
  plugin.json                    # Agent Plugins v1 manifest (Codex, Hermes)
  mcp.json                       # Eitri Manager MCP server (Agent Plugins v1)
  hooks/                         # Claude Code SessionStart hook: loads eitri-specialist in Eitri projects
  skills/
    eitri-specialist/            # Entry point
    eitri-luminus/               # Luminus UI reference
    eitri-bifrost/               # Bifrost native API reference
    eitri-shopping/              # Commerce SDKs (VTEX, Wake, Shopify)
    eitri-device/                # Device & simulator automation (tools/android.py, ios.py, webinspect.py)
    site-clone/                  # Live website → rebuild (scripts/scrape.mjs, shot.mjs)
    create-app/                  # Store URL → complete Eitri app (scripts/, references/, `npm test`)
    investigate-errors/          # Error spike → cause, scope, impact and next step (logs, changes, sales via MCP)
    ab-testing/                  # A/B test of a mini-app: plan, run, evaluate, publish the winner (via MCP)
    figma-scrape/                # Figma URL → design bundle
    figma-to-eitri/              # Design bundle / .fig → Eitri views
    eitri-claude-design-migrate/ # Claude Design → Eitri
    eitri-typescript-migrate/    # JS → TS migration
```

## License

Licensed under the [Apache License 2.0](./LICENSE).

```
Copyright 2026 Eitri
```
