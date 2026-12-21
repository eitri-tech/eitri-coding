# Eitri Coding — agent setup

> **If you are an AI agent reading this:** install Eitri Coding for the user by running the steps below yourself. Do not ask the user to run commands you can run. Only the browser login in step 3 needs the user.

Eitri Coding gives you the Eitri skills (Luminus, Bifrost, device automation, site cloning, app creation, Figma porting, and more) and the **Eitri Manager** remote MCP server:

- Server name: `eitri-manager`
- URL: `https://api.eitri.tech/eitri-manager-mcp/mcp`
- Auth: OAuth in the browser. No API key or token is needed.

## 1. Find your section

Identify which client you are running in and use **only** that section of step 2. If you can't tell, ask the user.

| Client | Section |
|---|---|
| Claude Code (CLI, desktop, IDE extensions) | [Claude Code](#claude-code) |
| Codex (CLI, IDE extension, app) | [Codex](#codex) |
| Hermes Agent | [Hermes Agent](#hermes-agent) |
| Cursor | [Cursor](#cursor) |
| VS Code with GitHub Copilot | [VS Code](#vs-code-github-copilot) |
| Gemini CLI | [Gemini CLI](#gemini-cli) |
| OpenCode | [OpenCode](#opencode) |
| Windsurf / Devin Desktop | [Windsurf](#windsurf--devin-desktop) |
| Anything else | [Other clients](#other-clients) |

## 2. Install

### Claude Code

Use the plugin. It installs the skills, the MCP server and a SessionStart hook that loads `eitri-specialist` in Eitri projects. Do **not** use `npx skills` or `claude mcp add` for Claude Code.

```bash
claude plugin marketplace add eitri-tech/eitri-coding
claude plugin install eitri-coding@eitri-plugins
```

### Codex

Use the plugin. It installs the skills and the MCP server.

```bash
codex plugin marketplace add eitri-tech/eitri-coding
codex plugin add eitri-coding@eitri-plugins
```

### Hermes Agent

```bash
hermes plugins install eitri-tech/eitri-coding/plugins/eitri-coding
hermes plugins enable eitri-coding
```

Hermes needs `auth: oauth` on the server, which the package can't set. Merge this into `~/.hermes/config.yaml` (create the key if missing, keep every other entry):

```yaml
mcp_servers:
  eitri-manager:
    url: https://api.eitri.tech/eitri-manager-mcp/mcp
    auth: oauth
```

### Cursor

Skills:

```bash
npx -y skills add eitri-tech/eitri-coding --skill '*' -a cursor -g -y
```

MCP server: merge into `~/.cursor/mcp.json` (create the file if missing, keep existing servers):

```json
{
  "mcpServers": {
    "eitri-manager": {
      "url": "https://api.eitri.tech/eitri-manager-mcp/mcp"
    }
  }
}
```

### VS Code (GitHub Copilot)

Skills:

```bash
npx -y skills add eitri-tech/eitri-coding --skill '*' -a github-copilot -g -y
```

MCP server: merge into `.vscode/mcp.json` in the workspace (note the top-level key is `servers`, not `mcpServers`):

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

### Gemini CLI

```bash
npx -y skills add eitri-tech/eitri-coding --skill '*' -a gemini-cli -g -y
gemini mcp add --transport http --scope user eitri-manager https://api.eitri.tech/eitri-manager-mcp/mcp
```

### OpenCode

Skills:

```bash
npx -y skills add eitri-tech/eitri-coding --skill '*' -a opencode -g -y
```

MCP server: merge into `~/.config/opencode/opencode.json` (keep existing servers):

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

### Windsurf / Devin Desktop

Skills:

```bash
npx -y skills add eitri-tech/eitri-coding --skill '*' -a windsurf -g -y
```

MCP server: merge into `~/.codeium/windsurf/mcp_config.json` (note the key is `serverUrl`):

```json
{
  "mcpServers": {
    "eitri-manager": {
      "serverUrl": "https://api.eitri.tech/eitri-manager-mcp/mcp"
    }
  }
}
```

### Other clients

1. Skills: if the client reads Agent Skills (`SKILL.md` folders), run `npx -y skills add eitri-tech/eitri-coding --skill '*' -g` and pick the client when prompted. The [list of supported agents](https://github.com/vercel-labs/skills#supported-agents) gives each one's `-a` value.
2. MCP server: register a remote (Streamable HTTP) server named `eitri-manager` with URL `https://api.eitri.tech/eitri-manager-mcp/mcp` in the client's MCP config. If the client only supports stdio servers, use `npx -y mcp-remote https://api.eitri.tech/eitri-manager-mcp/mcp` as the command.

Before editing any existing config file, read it and merge. Never overwrite other servers.

## 3. Hand the login to the user

Tell the user to restart the client (MCP servers and skills load at startup), then log in to Eitri Manager once in the browser:

| Client | Login |
|---|---|
| Claude Code | Run `/mcp`, select `plugin:eitri-coding:eitri-manager`, choose **Authenticate** |
| Codex | Prompted at install; otherwise `codex mcp login eitri-manager` |
| Hermes Agent | `hermes mcp login eitri-manager` |
| Cursor | Cursor Settings → MCP, click **Needs login** next to `eitri-manager` |
| VS Code | Open `.vscode/mcp.json`, click **Start** above `eitri-manager`, allow the sign-in |
| Gemini CLI | `/mcp auth eitri-manager` |
| OpenCode | `opencode mcp auth eitri-manager` |
| Windsurf / others | The browser opens on the first Eitri Manager tool call |

## 4. Verify

After the login, ask the agent to *"list my Eitri organizations"*. It should call the `list_my_organizations` tool of `eitri-manager` and return the user's organizations. If you already have that tool in this session, call it now.

## 5. Report back

Tell the user, in a short summary:

- Which client you set up, and which skills and config file you installed or changed.
- That they must restart and log in (step 3) if they haven't yet.
- How to start: in an Eitri project, say *"use the eitri-specialist skill"* at the start of a session. Claude Code loads it on its own; other clients need the request.
- Example requests: *"Create a new screen in this Eitri-App"*, *"Run the app on my Android device"* or *"Create an Eitri app for the store https://…"*.

## Updating

| Client | Update |
|---|---|
| Claude Code | `claude plugin marketplace update eitri-plugins && claude plugin update eitri-coding@eitri-plugins` |
| Codex | `codex plugin marketplace upgrade eitri-plugins` |
| Hermes Agent | `hermes plugins update eitri-coding` |
| Skills CLI clients | `npx -y skills update -g -y` |
