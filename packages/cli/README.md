# @soundchecklive/cli

A thin setup helper that wires a coding agent (Claude Code, Cursor, Codex, Gemini CLI, OpenCode,
Pi, Hermes Agent, or OpenClaw) to Soundcheck: MCP server addresses where a client supports them,
the bundled `soundcheck-live` skill, and a routing note pointing at it where the client has no
skills system of its own. `init` never handles API keys itself: it only ever writes MCP server
*addresses*, never credentials. A separate `login` command (below) can obtain and store an API
key via a browser-approval flow, for the few things that actually need one.

## Install (GitHub Release — no npm account needed)

```bash
npm install -g https://github.com/soundchecklive/live-event-tools/releases/download/v0.1.1/soundchecklive-cli-0.1.1.tgz
```

Or run directly with no global install:

```bash
soundcheck --help
soundcheck tools list --public --raw
```

This package is distributed as a tarball attached to [GitHub Releases](https://github.com/soundchecklive/live-event-tools/releases) (npm registry publishing is planned separately).

## Usage

```
npx @soundchecklive/cli init
```

In a terminal (and not under `--agent`), `init` first prints a short banner, then detects which
clients look set up in this project or your home directory, lets you pick which ones to
configure, and shows you the exact plan (every file it will write, and what it will add) before
writing anything. Outside a terminal, or whenever `--agent` is set, no banner is printed and
nothing is written without `--yes`.

```
npx @soundchecklive/cli init --client claude-code --dry-run
npx @soundchecklive/cli init --client cursor --yes
npx @soundchecklive/cli init --client codex,gemini-cli --public --yes
```

- `--client <id>` — pick one or more clients (repeat the flag, or pass a comma-separated list)
  instead of detecting/prompting. Ids: `claude-code`, `cursor`, `codex`, `gemini-cli`, `opencode`,
  `pi`, `hermes`, `openclaw`.
- `--dry-run` — always prints the plan and writes nothing, regardless of `--yes`.
- `--yes` — apply the exact plan that was just shown. Without it (outside an interactive
  terminal, or whenever `--agent` is set) nothing is written; you have to opt in explicitly.
- `--public` — also add the public (anonymous) MCP server, in addition to the member one, for
  clients that support MCP.
- `--agent <json|markdown>` — machine-readable output. Every invocation prints exactly one JSON
  document (or one Markdown document), including error cases, so a calling agent can always parse
  the result instead of scraping prose.

A successful `init` ends with a footer suggesting a concrete, keyless first question to ask in a
new agent session, so the thing you just set up is immediately useful.

Installed as `soundchecklive`, with `soundcheck` as a shorter alias for the same binary.

### What it writes, per client

| Client | MCP config | Skill | Routing note |
| --- | --- | --- | --- |
| Claude Code | `.mcp.json` → `mcpServers.soundcheck` (OAuth) | `.claude/skills/soundcheck-live/SKILL.md` | not needed (Claude Code auto-discovers skills) |
| Cursor | `.cursor/mcp.json` → `mcpServers.soundcheck` (OAuth) | not supported | `.cursor/rules/soundcheck-live.mdc` |
| Codex | `.codex/config.toml` → `[mcp_servers.soundcheck]` (OAuth) | not supported | a marked block appended to `AGENTS.md` |
| Gemini CLI | `.gemini/settings.json` → `mcpServers.soundcheck.httpUrl` (OAuth) | `.gemini/skills/soundcheck-live/SKILL.md` | a marked block appended to `GEMINI.md` |
| OpenCode | not written — its MCP config schema differs between 1.x and 2.x and this tool does not guess which one you run; use `opencode mcp add` | `.opencode/skills/soundcheck-live/SKILL.md` | a marked block appended to `AGENTS.md` |
| Pi | not supported | `.agents/skills/soundcheck-live/SKILL.md` | not supported |
| Hermes Agent | not supported | `.agents/skills/soundcheck-live/SKILL.md` (run `hermes skills trust` in the project to load it) | not supported |
| OpenClaw | not supported | `.agents/skills/soundcheck-live/SKILL.md` | not supported |

With `--public`, each client with MCP support also gets a `soundcheck-public` entry pointing at
`https://mcp.soundchecklive.io/public/mcp` (no auth).

The bundled skill is a minimal pointer, not the full `soundcheck-live` skill (that is a parallel
change, AX-8274): it says how to make a keyless first call and links to the full skill and
reference docs. A routing note is the same pointer content, placed where that client's own
context file conventions put it, for clients with no skills system (or where this tool hasn't
verified one exists).

Authentication for the member server is OAuth, handled by the client itself the first time you
use it (e.g. Claude Code's `/mcp` flow). **`init` never writes a key into any config file**, and
never reads, prints, requests, or stores one. If something you're using needs an API key
directly, run `soundchecklive login`, use your existing `SOUNDCHECK_API_KEY`, or create one in
the app under **Settings → Security → API keys**.

<!-- TODO(AX-8238/#8246 hold): once the Free-tier docs/pricing page at soundchecklive.io/auth.md
     is live on prod, point users there directly (README and/or CLI plan output) instead of the
     Settings → Security → API keys instruction above. Do not add that link before the hold
     clears; see soundchecklive/soundcheck-landing-page#107. -->

### Conflicts and safety

If an entry this tool manages (an MCP server name, the skill file, or the routing note) already
exists with content *different* from what this tool would write, it is left alone and reported as
a conflict — this tool never overwrites something it didn't write, and never prints a conflicting
MCP value (it could contain a credential a user hand-configured). Unrelated entries, and unrelated
comments and formatting in Codex's TOML or in a shared `AGENTS.md`/`GEMINI.md`, are always
preserved exactly, including files with no trailing newline or CRLF line endings. A routing-note
file with duplicated or malformed ownership markers is treated as a conflict and left untouched,
never guessed at.

When several selected clients share one artifact path (`.agents/skills/`, or a shared
`AGENTS.md`), it is written once; the others see it already matches and leave it alone.

If recording a change for undo fails after it was written, the change is rolled back immediately
rather than left in place untracked, and the command exits non-zero.

## `tools` / `call`

Agents and scripts can discover and invoke every Soundcheck MCP tool directly from the CLI over
Streamable HTTP (using `SOUNDCHECK_API_KEY`, or `~/.config/soundcheck/credentials.json` saved by
`soundchecklive login`):

```
npx @soundchecklive/cli tools list --read-only --search events --agent json
npx @soundchecklive/cli tools schema search_businesses --public --agent json
npx @soundchecklive/cli tools call search_event_guides --public --input '{"query":"UEF"}' --agent json
npx @soundchecklive/cli call list_events --input '{"limit":10}' --agent json
```

- `--public` targets the anonymous public MCP server (`https://mcp.soundchecklive.io/public/mcp`)
  and never sends an `Authorization` header.
- `--search <query>` and `--read-only` filter `tools list` results and keep output compact (full
  JSON schemas are returned by `tools schema <tool-name>`).
- `--input <json>` / `--input-file <path|->` pass tool arguments (capped at 1 MiB); defaults to
  `{}`.
- `--raw` prints the unwrapped JSON payload directly (no `{ command, ok, ... }` envelope) so
  scripts and agents can pipe straight into `jq`:
  ```
  npx @soundchecklive/cli tools list --public --raw | jq -r '.[].name'
  npx @soundchecklive/cli call search_event_guides --public --input '{"query":"UEF"}' --raw | jq '.data.results[0].url'
  ```
- `--timeout <ms>` overrides the request timeout (integer between `1000` and `120000` ms).
- `--mcp-url <url>` (or `SOUNDCHECK_MCP_URL`) overrides the MCP endpoint directly; `--api-url`
  (or `SOUNDCHECK_API_URL` or the URL saved by `login`) derives `<base>/mcp` or
  `<base>/public/mcp` when set to a non-default host.

## `api`

Send authenticated REST requests against the Soundcheck API (using the same credential chain as
`tools`):

```
npx @soundchecklive/cli api GET /api/v1/events --query limit=10 --agent json
npx @soundchecklive/cli api POST /api/v1/events --data '{"name":"Main Stage"}' --agent json
npx @soundchecklive/cli api GET /api/v1/public/directory/cities --public --raw | jq -r '.data.cities[].city_key'
```

- Paths must be relative and start with `/` (external URLs, `//`, and `..` segments are rejected).
- `--query <k=v>` and `--header <Name: Value>` are repeatable. Forbidden headers (`Authorization`,
  `Host`, `Cookie`, `Proxy-Authorization`) are rejected.
- `--data <json>` / `--data-file <path|->` pass the request body (not allowed on `GET`).
- `--raw` prints the unwrapped response body directly for piping; `--timeout <ms>` overrides the
  request timeout (`1000..120000` ms).

## `auth status` / `logout`

```
npx @soundchecklive/cli auth status --agent json
npx @soundchecklive/cli logout
```

`auth status` reports whether a key is configured (`env`, `file`, or `none`) plus the resolved
API/MCP URLs — **it never prints the key**. `logout` removes `SOUNDCHECK_API_KEY` and
`SOUNDCHECK_API_URL` from `~/.config/soundcheck/credentials.json`, preserving any other keys (and
deleting the file when empty).

## `directory`

```
npx @soundchecklive/cli directory cities
npx @soundchecklive/cli directory venues --city austin--tx--us
```

Calls the live, keyless public directory API (`https://api.soundchecklive.io` by default) — no
key is ever read, sent, or needed. `directory cities` lists cities with a `city_key`; pass that as
`--city` to `directory venues` to list venues there. Both support `--agent json`/`--agent
markdown`. Requests time out after 10 seconds, and any error or server-provided name/message is
sanitized of control characters before it reaches your terminal.

- `--api-url <url>` (or the `SOUNDCHECK_API_URL` env var, which it overrides) — use a different
  API host, e.g. `https://dev.api.soundchecklive.io`. Must be `https://` (or `http://localhost`
  for a local dev server); a flag value wins over the env var, which wins over the default.

## `doctor`

```
npx @soundchecklive/cli doctor
```

Checks, without printing any secret or environment variable:

- whether each client's MCP config (where supported) has the expected `soundcheck` entry;
- whether the Soundcheck skill looks installed (`SKILL.md` under any of `.agents/skills/`,
  `.claude/skills/`, `.cursor/skills/`, `.codex/skills/`, `.gemini/skills/`, or
  `.opencode/skills/`);
- that the public MCP endpoint answers an anonymous `initialize` call;
- that the member MCP endpoint challenges anonymous requests with `401` and a
  `WWW-Authenticate` header (confirming OAuth is actually required, rather than treating any
  `40x`/`200` as fine).

Exits non-zero if anything above isn't in the expected state.

## `undo` / `init undo`

```
npx @soundchecklive/cli undo
```

Removes only the entries a prior `init` on this machine actually wrote (tracked in
`.soundchecklive/cli-receipt.json`, which only ever records client ids, file paths, and the fixed
server names this tool manages — never a config value). Before removing anything, it compares the
entry currently on disk against the exact value this tool would have written; if you've edited it
since, undo leaves it alone and reports it as preserved rather than guessing. Any other edits to
the same file (yours, or another tool's) are left untouched either way. Now-empty directories this
tool created to hold a skill or routing note are cleaned up; a client's own top-level directory
(`.claude/`, `.cursor/`, etc.) is never removed.

## `login`

```
npx @soundchecklive/cli login
```

Starts a browser-approval key claim against the live API, prints a short verification link and a
6-digit code, opens your browser to it (in a terminal, unless `--no-open`), and waits for someone
to approve or deny it in the app. Once approved, the key is saved locally — **the raw key is
never printed to stdout, stderr, or any log**, under any outcome, including a malformed or
hostile response from the backend.

- By default, the key is saved to `~/.config/soundcheck/credentials.json` (created mode `0600`,
  parent directory `0700`), as `{"SOUNDCHECK_API_KEY": "...", "SOUNDCHECK_API_URL": "..."}`. Any
  other keys already in that file are left untouched.
- `--env-file <path>` saves it there instead, as `SOUNDCHECK_API_KEY=...` /
  `SOUNDCHECK_API_URL=...` lines merged into the file (preserving every other line, comment, and
  the file's existing CRLF/LF style) rather than the JSON file above. The file's parent directory
  must already exist.
- Either target is refused — before anything is written — if it is a symlink (anywhere in its
  path, not just the immediate parent) or a file git already tracks, so a stray `--env-file`
  pointed at a committed `.env` can never pick up a secret.
- `--no-open` skips auto-opening a browser even in an interactive terminal; the link and code are
  always printed regardless.
- `--api-url <url>` / `SOUNDCHECK_API_URL` override the API host the same way they do for
  `directory` (above).
- `--agent <json|markdown>` prints two machine-readable documents instead of prose: one with the
  verification link/code as soon as the claim starts, and one with the final result once it
  resolves — neither ever contains the key.
- The wait is bounded by the code's own expiry; Ctrl+C cancels cleanly at any point. A denied or
  expired code, or a backend error, exits non-zero with a plain explanation and nothing saved.

## Development

Run from a checkout: `.nvmrc` (24.24.0) matches the rest of this monorepo for day-to-day
development, but the published package targets Node `>=20.0.0` (see `engines` in
`package.json`) — a separate, lower bar for the people who `npx` it. `cli-ci.yml` checks both: the
full suite under 24.24.0, and a Node 20 job that builds, packs the real tarball, installs it with
scripts ignored (like a real consumer), and runs the installed `soundchecklive`/`soundcheck` bins.

This package is self-contained — its own `package.json`, dependencies and tests, not part of the
mobile app's build.

```
node ../scripts/package-install.mjs .
npm run type-check
npm run lint
npm run build
npm test
```

`npm run build` compiles `bin/` and `src/` to `dist/`, which is what `bin` in `package.json`
actually points at (plain `.ts` source doesn't run on Node 20 without a loader). `npm pack` runs
`build` first (via `prepare`), so the tarball always ships a fresh `dist/`.
