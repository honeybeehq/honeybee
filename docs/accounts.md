# Accounts

This is the current guide to accounts in Honeybee v2: what an account is, how to
add one and sign in, what differs per harness, how accounts are leased to other
nodes, and what the refusals mean. `hive account` with no arguments prints the
full usage line for every subcommand.

## What an account is

An account is one provider identity for one harness, for example a Claude
subscription, an OpenAI API key for Codex, or a Google sign-in for agy. It is
held by the node's daemon:

- **Home.** Each account has its own home directory. Honeybee runs the harness
  with that home, so two accounts of the same harness never share a sign-in.
- **Vault.** The daemon keeps a copy of the account's credential in the vault
  (`~/.hive/vault`). Activation installs it into the home before a runtime
  starts. The vault is local only and is never synced.
- **Status.** `hive account list` shows each account's status (`ok`,
  `auth_needed` or `paused`) and its credential health,
  `creds=absent|unverified|verified`. An account is never `ok` without a
  credential.

A bee spawned with `--account <selector>`, `--account auto` or `--account rr`
(or the `claude-auto` / `codex-rr` shorthand) runs on one account. An account
selector is the account id or its label. agy also honours Project and Champion
pins: see [Choosing an agy account](#choosing-an-agy-account).

## Adding an account and signing in

```sh
hive account add <harness> <label> [--import-existing]
hive account add <harness> --native [label]
hive account import <harness> [--label l]
hive account login <selector> [--method <id>] [--remote] [--no-wait] [--replace-account]
hive account login-status <selector>
hive account login-cancel <selector>
hive account capture <selector> [--replace-account]
hive account verify <selector>
```

`hive login <account>` is an alias of `hive account login`.

### Add

`add` creates a logged-out account: status `auth_needed`, `creds=absent`. Sign in
next with `login`.

`--import-existing` imports the machine's existing sign-in instead. It looks in
the account home or a leftover vault entry first. Then it looks in the harness's
own home: `CODEX_HOME`, `CLAUDE_CONFIG_DIR` and so on when set, else `~/.codex`,
`~/.claude` and so on. For Claude on macOS it reads the Keychain item. When
nothing can be imported, `add` is refused with `no_credentials_to_import`, which
names every path it checked, and no account is created.

An imported credential is `unverified` until something proves it. The daemon
runs the harness's real probe right away. `verify` runs it on demand: it exits 0
only when the provider answered an authenticated read. If the probe reports
`auth_needed`, log in again.

`add <harness> --native` and `account import <harness>` adopt this computer's
own harness login as the node's native account. Honeybee does not copy or change
that login, and it stays signed in. For Claude and Codex, Honeybee checks the
configured directory and the standard directory, and asks the CLI for the
sign-in type when macOS holds it in Keychain. `node.harnesses` reports
`subscriptionLogin` separately. `account.import` with `subscriptionOnly`
rechecks that a subscription is still present before adopting it.

### Log in

`login` runs a sign-in flow that the daemon owns. The daemon either talks to the
provider directly or runs the vendor's CLI in its own worker. There is no tmux
seat to attach to. The command prints the method, the sign-in URL, any device
code and the fields it needs. On a TTY it then drives the flow: you open the URL
in your browser and type secrets without echo. It exits 0 once the credential is
validated and captured.

- `--method <id>` picks one of the harness's methods (see
  [Per-harness notes](#per-harness-notes)). `login-status` and
  `hive account get <selector>` list the flow's other methods.
- `--remote` picks a method that does not need a browser on this node, such as
  a device code or an API key.
- `--no-wait` starts the flow and returns. Use `login-status` to follow it and
  `login-cancel` to stop it.

On macOS, Apiary registers a verified download in the local daemon data
directory as `apiary-claude.json` or `apiary-codex.json`. The record points
to the kernel profile’s harnesses directory. Login, version checks and
sessions prefer PATH and vendor installs. An executable that failed its
version check is skipped only until the file changes.

### Capture

`capture` is the recovery path when the sign-in already completed outside a flow.
It validates the credential that is current right now, saves it to the vault and
marks the account `ok`. For Claude and Cursor it reads the provider's own store
when that store exists. For the other harnesses it reads the account home.

### `--replace-account`

Login and capture refuse a credential that belongs to a different user than the
one the account holds. The refusal reason is `different_account`. When Honeybee
cannot tell which user the credential belongs to, the reason is
`identity_unverified`. Nothing changes in either case. Pass `--replace-account`
to take the new credential anyway. This check applies to Cursor accounts and to
accounts under central credential ownership (see
[Credential status](#credential-status-and-central-ownership)).

## Renaming an account

```sh
hive account rename <selector> <label>
```

`rename` changes only the account's label: the label `hive account list` and
Apiary show, which also works as a selector. The account id, its home, its vault
entry and its credentials stay the same, and bees on the account keep running.
Words after the selector are joined with spaces. The daemon trims the label and
refuses an empty one, or one longer than 200 characters, with `invalid_request`.
An unknown selector is `account_not_found`. Renaming to the current label
changes nothing and reports `unchanged`.

The RPC verb is `account.rename {id, label, idempotencyKey?}`. It returns
`{account, applied}` and emits the usual `account.put`, so mirrors pick up the
new label. Daemons that have it advertise the capability `account.rename.v1`.
Renaming a leased copy changes the label on this node only.

An account whose label is still Apiary's placeholder (one matching
`/^new-[a-z0-9]{1,8}$/`) is renamed to the signed-in email when a sign-in or
capture succeeds. The email comes from:

- Claude: the token response's `account.email_address`, else the profile's
  `account.email`, else Claude Code's `.claude.json` `oauthAccount.emailAddress`
  in the account home.
- Codex: the `email` claim of `tokens.id_token` in `auth.json`, else its
  `https://api.openai.com/profile` claim's `email`. The token is decoded for
  this, not verified.
- agy: `id_token_email` beside the OAuth token (see agy below).

Only a trimmed email with an `@`, no control characters and at most 200
characters is used; anything else, or no email, leaves the label as it is. A
label that does not match the placeholder pattern is never replaced. The id,
home and credentials stay the same, the daemon logs
`account.login.relabeled account=<id>` and emits `account.put`.

## Per-harness notes

### Claude

- `claude-browser` runs Claude Code’s own login on this computer and forwards
  its browser launch URL. Claude Code owns the localhost callback and PKCE.
  For centrally managed accounts the authority still takes the grant in place.
  An explicitly requested local browser login for an adopted Claude or Codex
  account runs the original CLI in its native environment. It must exit
  successfully and the subscription must be present in that same location.
  Honeybee never captures that login into a managed account.
  The default `claude-oauth` accepts a pasted response from any computer.
- On macOS the credential lives in the Keychain item for the account home. The
  vault keeps it as `.credentials.json`. Honeybee names the item's account the
  way Claude Code does: `$USER`, or `claude-code-user` when that name has
  characters other than letters, digits, `.`, `_` and `-`.
- When Claude rejects a refresh token that the daemon sent, the daemon re-reads
  the Keychain item (the home's `.credentials.json` when there is no Keychain).
  If the Claude CLI has rotated the chain since, the daemon uses the newer
  token: as it is while it is still fresh, otherwise for one more refresh. It
  never sends a rejected token again, and a rejected retry is final.
- `hive account credentials …` can make Honeybee the sole owner of the
  account's refresh token (see
  [Credential status](#credential-status-and-central-ownership)). A centrally
  managed Claude account logs in again in place, without stopping its bees.
- `hive swap-account <bee> <account>` moves a Claude bee to another Claude
  account. The bee resumes under a new session id
  (`--resume <seed> --fork-session`) in the destination home. The swap first
  copies the conversation (`projects/<cwd-key>/<seed>.jsonl` and its sibling
  `<seed>/` directory) into the destination home, and never overwrites a copy
  that is already there. When no transcript exists for the seed, the swap is
  refused with `transcript_unavailable` and the bee stays on its current
  account.

#### claude.ai connectors

Honeybee turns claude.ai cloud connectors off for every Claude launch by
setting `ENABLE_CLAUDEAI_MCP_SERVERS=false` (`v2/daemon/src/claudeConnectors.ts:11,86-93`).
A launch gets them back only when all of these hold
(`v2/daemon/src/claudeConnectors.ts:45-62`):

- the account is a local Claude login (never a leased copy or another harness);
- the account's scope is not `off`;
- the Apiary kernel attested the bee on `spawn`, `bee.handoff` or
  `bee.reconfigure` (`claudeConnectorsAttestation`), the bee runs in a personal
  home, and the account's login is the one the grant was first used with;
- the bee is a Champion, or a personal chat while the scope is `personal`;
- no layer (agent spec, bee or account env) sets the variable to `false` or `0`.

The account scope is `off`, `champions` (the default) or `personal`. It is
always `off` for leased and non-Claude accounts
(`v2/core/src/accountLease.ts:55-58`). There is no CLI for it: only the
registered direct local authority sets it, with the
`account.setClaudeAiConnectors {id, scope}` RPC. It refuses a leased account
(`account_leased`) and a non-Claude account or unknown scope
(`invalid_request`) (`v2/daemon/src/daemon.ts:9016-9023`). A change applies at
each bee's next launch (`v2/daemon/src/protocol.ts:1445-1451`).
`view.claudeAiConnectors` shows `{allowed, reason, pending}`; `pending` means
the running generation launched with a different decision.

### Codex

- `codex-browser` (the default): sign in with ChatGPT. `codex login` waits for
  the callback on localhost, so the browser must run on this node.
- `codex-device` (the default with `--remote`): open the sign-in page anywhere
  and enter the code shown.
- `codex-api-key`: paste an OpenAI API key. It is checked against the API before
  it is saved.
- Central ownership is supported. To recover a centrally managed Codex account,
  run `credentials disable`, log in natively, then run `credentials enable`.
- `swap-account` carries the Codex conversation too. It is refused with
  `transcript_unavailable` when the conversation cannot be carried.

```sh
hive login codex-work --method codex-api-key
hive login codex-work --remote        # device code instead of the localhost callback
```

### Cursor

- One method: `cursor-browser`. Approve access in your browser; Cursor finishes
  the sign-in by itself, so a remote browser works. The flow runs Cursor's own
  `agent login` (or `cursor-agent`).
- Cursor keeps one machine-wide login: the macOS Keychain, or a global
  `auth.json`. A login or capture therefore takes whatever Cursor is signed in
  as on this computer. It refuses a different Cursor user than the account
  holds, or a user already held by another local Cursor account. Use
  `--replace-account` to take it anyway.
- Login and capture also refuse, with `credential_stale`, a sign-in that is
  past its expiry or that Cursor just rejected with HTTP 401. Sign in to Cursor
  again, then run `hive account login`.
- Honeybee never refreshes a Cursor token itself. Shortly before a token
  expires, or after a 401, the node that owns the account re-reads Cursor's own
  login on this computer and takes it if it is the same user and a newer token
  ([ADR 004](adr/004-cursor-recapture-machine-login.md)).
- Every runtime that gets a Honeybee Cursor token runs with
  `AGENT_CLI_CREDENTIAL_STORE=memory`, so it cannot overwrite or clear the
  machine's login. A spawn that passes a token needs Cursor agent CLI 2026.06.02
  or newer.
- Leases to other nodes carry the access token only. A leased Cursor account
  never reads the satellite's own Cursor login and cannot log in or capture
  there.

### Grok and Kimi

- One method each: `grok-cli` and `kimi-cli`. Both are device-code sign-ins and
  work from a browser on another computer: open the sign-in page anywhere and
  enter the code shown.
- The daemon runs `grok login --device-auth` or `kimi login` in its worker over
  pipes, not the bare TUI, which never prints a URL or code to a worker.

### agy (Google Antigravity CLI)

Each agy account keeps its sign-in in its own home, under
`.gemini/antigravity-cli/`. `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` makes agy write
its login there; without it agy would use one macOS Keychain item for every
sign-in.

A placeholder-labelled agy account that finishes a Google sign-in or capture
takes the email its `antigravity-oauth-token` names (`id_token_email`) as its
label, as described in [Renaming an account](#renaming-an-account).

A session runs as `agy acp --gemini-dir <account home>/.gemini` with the
person's own `HOME`. agy then keeps all of its own files (sign-in, config,
skills, MCP tool schemas, conversations) in the account home, and everything
else in the session (git, gh, ssh, package caches, the `hive` command) reads the
person's home. A bee whose stored environment still names the account home as
`HOME`, from before this arrangement, runs the same way. A session with MCP
servers names a folder of its own in the account home instead; see below.

Honeybee's own account work (the sign-in, the sign-in check, the token refresh)
still runs agy with `HOME=<account home>`. The four methods are agy's own ACP
auth methods:

- `oauth-personal` (the default, "Sign in with Google") and `oauth-business`
  ("Sign in with Gemini Enterprise") run `agy acp --login`. Paste the code
  Google shows. Both work from a remote browser.
- `gemini-api-key` takes a Gemini Developer API key. It is checked against the
  Gemini API before it is saved.
- `agent-platform` takes a Google Cloud project, a location and a service
  account key (Vertex AI / Application Default Credentials).

`.gemini/antigravity-cli/honeybee-auth.json` names the account's method. An API
key or Agent Platform account reaches agy only as runtime environment
(`HIVE_AGY_AUTH_METHOD`, `GEMINI_API_KEY`, `GOOGLE_CLOUD_PROJECT`,
`GOOGLE_CLOUD_LOCATION`, `GOOGLE_APPLICATION_CREDENTIALS`), never through
`bee.env`. The daemon's own Google keys are blanked for agy bees.

Every agy bee runs `agy acp` (the Agent Client Protocol), whatever its sign-in
method. Print-mode flags left in older bees' args are dropped. Session logs
written in print mode still project.

An agy bee takes `next` mail inside its running turn. Honeybee writes the
message as another `session/prompt`, which agy treats as a steer: the model
reads it after its current step, at the next tool boundary. When agy accepts a
steer it answers the earlier prompt at once with `end_turn`, and the steer's
own reply ends the turn; Honeybee passes over that early reply, so the bee
stays `running` through one turn. A message that needs a turn of its own
(human-first, mail batching) still waits for the turn end. `now` stays cancel
first: `session/cancel`, then the message as a new prompt once the cancelled
prompt has answered; nothing is written while the cancel is in flight. agy
refuses a steer while the running prompt is being cancelled or waits on a
permission or question answer. Honeybee keeps a refused steer and writes it
again when the running prompt answers. In the transcript a steer is a user
message inside the running turn, agy's early reply adds its token usage without
ending the turn, and a refused steer shows a note where agy refused it and is
not repeated when it is written again. This record of written prompts lives in
the daemon's memory: after a daemon restart in the middle of a steered turn the
bee may show idle for a moment at agy's early reply, and a steer refused just
before the restart is not written again.

When agy's model asks with its `ask_question` tool, agy ends the turn and waits
for the answer as the next message; it sends Honeybee no request to answer. The
transcript shows the question as an `ask_question` tool call with its options
(a recommended option is flagged), followed by agy's own text version of it.
Reply with an ordinary message, for example `2: Blue`, or the question on one
line and the choice on the next when several were asked.

agy loads MCP tools on demand for servers listed in its own
`config/mcp_config.json`: the model reads a tool's definition from a file and
runs it with agy's `call_mcp_tool`. Servers passed in ACP `session/new` do not
get this. agy loads all of their tools up front and silently drops the largest
once tool definitions, skills and plugins together pass one shared budget
([google-antigravity/antigravity-cli#1530](https://github.com/google-antigravity/antigravity-cli/issues/1530)).
A tool loaded up front also fails the whole turn with `INVALID_ARGUMENT (code
400)` when its schema is outside the subset Gemini accepts, such as an array
with no `items`; a tool loaded on demand does not.

So Honeybee hands agy no server in `session/new`. A session with MCP servers
runs in a folder of its own, `<account home>/.gemini-sessions/<bee id>`, named
with `--gemini-dir`:
- `config/` and `antigravity-cli/` are folders of the session's own. Each
  holds a link to every entry of the account's folder of the same name, except
  the two things the session owns: `config/mcp_config.json` and
  `antigravity-cli/mcp/`. Every other entry of the account's `.gemini` is
  linked as it is. Sign-in, conversations, skills and settings stay the
  account's, so a conversation started in the account's folder resumes in the
  session's, and a token agy refreshes in a session (it rewrites the file in
  place) lands in the account.
- `config/mcp_config.json` is written for the session (mode `0600`): the
  servers in the account's own `mcp_config.json`, then the session's, which win
  a shared name. The account's file is never written.
- `antigravity-cli/mcp/` (mode `0700`) is where agy writes each server's tool
  definitions, in `mcp/<server>/`. It starts empty, is kept from one start of
  the session to the next, and is never the account's or another session's.
  When two agy processes write one `mcp/<server>/`, one of them loads its tools
  up front and drops the largest. That happened while sessions shared the
  account's folder, whenever one started or resumed beside another.
- No link is made in `antigravity-cli/` to a SQLite `-wal`, `-shm` or
  `-journal` file. SQLite finds them beside the real database a link points
  at, so sessions and the account share one database through one log.
- An entry agy first makes in the session's `antigravity-cli/` or `config/`,
  because the account's folder did not have it yet, is the session's and stays
  so.
- The folder is made again at every start of the session and removed when the
  bee is deleted; archiving keeps it. A file agy itself wrote there is kept. A
  folder from before `antigravity-cli/` was the session's own, where it was one
  link to the account's, is changed over at the session's next start: the link
  is removed and nothing behind it.
A session with no MCP servers runs in the account's `.gemini`, as before. So do
Honeybee's own runs of agy (sign-in, sign-in check, limits probe).

Two sessions of one account never start at the same moment. A session whose
account has another agy session still booting waits for it, at most 30 seconds
(`runtime.start.held … code=agy_account_starting` in the daemon log). Sessions
of different accounts do not wait for each other. The wait dates from when
sessions shared the account's `antigravity-cli/mcp/` and only kept two starts
apart, not a start beside a running session. It stays until starting sessions
of one account at once is measured with real agy.

The session's servers are Honeybee's own gateways, as stdio entries, and those
in `--mcp-config <file>`: the per-bee file Apiary writes, in Claude's format
(daemon capability `agy.mcp_config.v1`). The flag never reaches agy. Each entry
is handled by type:
- A stdio entry (`command`, `args`, `env`) is written as it is.
- An `http` entry (`url`, `headers`) is written as it is; agy speaks Streamable
  HTTP itself. The URL must be `http` or `https` without credentials. `${VAR}`
  in a header is filled in from the session's environment.
- An `sse` entry, or one that is neither, is refused and logged as
  `agy.mcp_config.refused`.
The headers (the token) are in the session's `mcp_config.json` and nowhere
else: no argv, environment, ACP message or log.

A server may mark a tool with `_meta: {"antigravity/alwaysLoad": true}` to have
agy load it up front. Marked tools share the budget above: mark more than fit
and agy drops the largest of them. Their schemas must be ones Gemini accepts.

An agy bee takes `--append-system-prompt <text>` like Claude (daemon capability
`agy.system_prompt.v1`); it may be repeated. The flag never reaches agy. When
agy's `initialize` advertises `agentCapabilities._meta.antigravity.systemPrompt.append`,
every `session/new` and `session/resume` carries
`_meta: {antigravity: {systemPrompt: {append: <text>}}}`. The text is the bee's
own `--append-system-prompt` values, then the placement note after a move,
joined by blank lines. The flag is stored in the bee's args, so a revive, a move
and `swap-account` (which starts a fresh agy session) send it again. An agy that
does not advertise it gets no `_meta`.

Installed skills go to `.gemini/config/skills/` in each agy account home, where
agy reads global skills.

#### agy limits

The limits probe (`account.limits`, the background sweep, `account.verify`)
reads a Google sign-in's quota with `agy -p /usage --output-format json`. agy
answers that slash command itself: no model turn, no tokens (`num_turns: 0`).
It runs in the account home the way the sign-in check does: `HOME=<account
home>`, the daemon's Google keys blanked, `AGY_CLI_DISABLE_AUTO_UPDATE=true`
and `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1`, stdin closed, killed after
one second under `accounts.limitsFetchTimeoutMs` (15 s by default). It never reads the
person's own `~/.gemini`. agy's output never reaches a log or an error.

agy's buckets become the row like this (`usedPercent = (1 -
remaining_fraction) * 100`, the fraction clamped to `[0, 1]`; a
`reset_time` of `1970-01-01T00:00:00Z`, or one that cannot be read, is
`resetsAt: null`):

| agy bucket | Row field | `displayWindows` entry |
| --- | --- | --- |
| `gemini-5h` | `fiveHourPct`, `fiveHourResetsAt`, `fiveHourMinutes: 300` | `{key: "gemini-5h", label: "gemini 5h", windowMinutes: 300}` |
| `gemini-weekly` | `weeklyPct`, `weeklyResetsAt`, `weeklyMinutes: 10080` | `{key: "gemini-weekly", label: "gemini weekly", windowMinutes: 10080}` |
| `3p-5h` | none | `{key: "3p-5h", label: "third-party 5h", windowMinutes: 300}` |
| `3p-weekly` | none | `{key: "3p-weekly", label: "third-party weekly", windowMinutes: 10080}` |

Each `displayWindows` entry also carries `usedPercent` and `resetsAt`. Only
the Gemini buckets drive routing and the weekly ceiling.

These are `readable: false`:

- `unsupported`: an API-key or Agent Platform account, a native account, an
  account whose sign-in is only in the vault, an agy older than 1.5.21 (its
  `--version` is checked first, once per binary, because an older agy would
  send `/usage` to the model), or an answer with no quota buckets (Business
  and Enterprise sign-ins). agy is not run for the first four.
- `auth_failed`: agy says the account is signed out. The account becomes
  `auth_needed`, as after a failed sign-in check. A token file Honeybee cannot
  read also reports `auth_failed`; agy is not run for it.
- `auth_expired`: the stored Google sign-in has no refresh token. agy is not
  run.
- `timeout` / `provider_error`: agy timed out, is not installed, exited
  non-zero, or printed something that is not JSON. The last readable row is
  kept.

agy runs at most once a minute per account while its sign-in files are
unchanged; a call within that minute returns the stored row. One run per
account is in flight at a time. While it runs, a lease mint for the account is
refused with the retryable `lease_unavailable` (agy may refresh its Google
token during the run). agy runs in a process group of its own; a timeout kills
the whole group, so a helper agy leaves behind cannot keep the run open. Any
run that changed the token files records a new credential generation.

`hive account verify <selector>` also runs one sign-in check (`agy models` in
the account home). A signed-out account is otherwise learned from a session's
own auth error: the bee is flagged `auth_needed` and so is the account. A
lease mint still refreshes a Google sign-in that is near expiry (see
[Leasing](#leasing-accounts-to-other-nodes)).

#### Choosing an agy account

An agy account is chosen the way the other harnesses' accounts are (daemon
capability `agy.auto_account.v1`). An agy spawn, `champion.start`,
`bee.handoff` or `bee.import` without an explicit account uses the account
pinned to its Project or Champion. Without a pin, it gets the normal automatic
pick among the node's agy accounts: signed in, not paused, not known to be
limited. `--account auto`, `--account rr`, `agy-auto` and `agy-rr` work the
same way. An explicit account wins over a pin, and a pin wins over the
automatic pick.

When the node has no agy account at all, the start is refused with the typed
error `agy_account_required`, `details.fix: "add_account"`: "there is no agy
account on this node yet; add one (in Apiary: Add account, then Antigravity; or
hive account add agy <label>), then start again". `account: null`
(`--account none`) asks for this computer's own agy sign-in and is refused
(`details.fix: "choose_account"`), even under a pin. `account.admission.acquire`
for agy still needs exactly one agy account in `onlyAccountIds`. Rotation after
a rate limit and weekly-ceiling moves still leave agy out.

An agy session stored without an account, such as one created by an older
runtime, is held. It cannot start (revive, a wake or a send). If its runtime is
already alive, for example one adopted by a new daemon, it gets no turns. At
the next delivery it is stopped (`stopped_by_system`, reason
`agy_account_required`), and its restart is then held. The bee view
carries `accountRequired: {code: "agy_account_required", message}` whenever an
agy bee has no account. While no other `resource_blocked` flag is open, the hold
also sets one whose `flagDetails` row carries `code: "agy_account_required"`.
The bee shows as waiting for you. Its mail stays queued, and nothing is
dropped. `hive bee swap-account <bee> <agy account>` binds it, and the held
start and mail then run in order. agy does not support `bee.fork`.

Running agy on this computer's own agy sign-in is not supported yet (HON-54).
`account.add --native` for agy is refused with `agy_native_unsupported`.
`account.import` for agy, and `account.add --import-existing` reading the
computer's own agy home, are refused with `agy_native_import_refused`. To use
agy, sign an agy account in with `hive account login <account>`, or use Add
account in Apiary.

```sh
hive account pin <project|champion> <id> <agy account>
hive account unpin <project|champion> <id>
hive account pins
```

A pin applies to a spawn by this order: the pin for the bee's
`apiary:project=<id>` tag, then the pin for its `apiary:champion=<id>` tag, then
the same lookup up its local parent chain. A Project's workers and a
Champion's sessions and subagents therefore run on the pinned account. An
explicit account at spawn wins over a pin. A pin never blocks an explicit move
of one session. `bee.handoff` to agy with no target account resolves the pin
from the bee's own tags and parents. Removing an account clears its pins; a spawn
under a pin whose account no longer exists is refused with
`agy_account_required`, naming the pin.

#### Rate limits and moving a session

Besides the [limits probe](#agy-limits), Honeybee learns a rate limit from the
end of a turn. A prompt that ends with a JSON-RPC error that has code 429, a
`RESOURCE_EXHAUSTED` status, or rate-limit, quota or "too many requests"
wording ends the turn with `turnStop.reason: "rate_limited"`. Only the text of
an ACP error is matched, never assistant output. `turnStop.detail` starts with
what matched, such as `matched error code 429:`, `matched error status
RESOURCE_EXHAUSTED:` or `matched error text "too many requests":`, so a text
match can be told apart from a status match. Then:

- The bee is flagged `resource_blocked` and the account records the limit.
- `resetsAt` is set only when agy states an absolute reset time (`resetTime`,
  `resetsAt` and similar fields in the error). A relative retry delay is
  reported as `retryAfterSeconds`, as agy said it. Otherwise the reset is
  unknown (`null`). Honeybee never estimates one.
- The turn's messages are held so that a move or retry can replay them. The
  hold never gates delivery. A new message to the bee cancels the hold
  (`superseded_by_message`) and is delivered normally. The stopped message is
  dropped: it is not replayed, and a later move or retry never brings it
  back. To run it again, send it again. If agy is still limited,
  the new turn stops and holds the new message instead. That is one attempt per
  sent message, and never a timer.
- The held turn is never resumed by itself, not even after a stated reset.
- While a turn is held, the idle runtime is not stopped. After a machine
  restart, `turnStop` and its reason still show, with the stopped message in
  `heldMessageIds`. Sending again revives the bee and runs the new message. The
  stopped message is not replayed. Its mailbox row shows it was delivered to
  agy, so show `heldMessageIds` as stopped, not done.

A prompt that ends with `stopReason: "refusal"` ends the turn with
`turnStop.reason: "refusal"`. Nobody has yet seen agy's real limit signal, and
a refusal may be a content refusal, so it is not treated as a rate limit: it
holds the turn the same way, but it sets no flag and no limit on the account.

`hive bee swap-account <bee> <agy account>` (`bee.swapAccount`) moves that one
session. With a held turn, the move claims it and replays the held messages. `bee.swapAccount` to the bee's own account is the
explicit retry: it resumes the same agy session. `account: "auto"` and `"rr"`
are refused for an agy move.

A move to another account starts a fresh agy session and replays the held
message, but it does not carry the earlier context (`transcript: "fresh"`),
because agy keeps its sessions in the account home.

A stop reason or error that Honeybee does not recognise ends the turn with
`turnStop.reason: "unknown_stop_reason"`. It is never treated as a normal turn
end, and nothing is held.

agy sometimes reports a backend error as the whole assistant reply and ends
the prompt with `end_turn`. One example is
`⚠ INVALID_ARGUMENT (code 400): * GenerateContentRequest…`. When the turn's
entire reply is one such envelope, it ends the turn with
`turnStop.reason: "provider_error"`. The envelope is ⚠, a gRPC status name, then
`(code NNN):`, and the reply is at most 4,000 characters. The stop carries
`errorCode` and the text in `detail`, and nothing is held. A
`RESOURCE_EXHAUSTED` or 429 envelope is `rate_limited` instead, and
`UNAUTHENTICATED` or sign-in wording also flags `auth_needed`. A reply of at
most 4,000 characters that starts with ⚠ or `agent executor error:` and has
sign-in wording (for example `refresh token`) is also a `provider_error` and
flags `auth_needed`. Prose that merely mentions an error is a normal turn. A bee
with a `provider_error` stop counts as waiting for you while it is not working.

#### agy RPC shapes

Bee view (`view`, `list`, snapshot), absent when it does not apply:

```ts
turnStop?: {
  reason: "rate_limited" | "refusal" | "provider_error" | "unknown_stop_reason";
  stopReason: string | null;
  errorCode: number | null;
  detail: string;
  resetsAt: number | null;
  retryAfterSeconds: number | null;
  account: string | null;
  generation: number;
  at: number;
  held: boolean;
  heldMessageIds: number[];
  recoveryId: string | null;
};
accountPin?: { scope: "project" | "champion"; id: string; account: string };
```

`turnStop` describes the bee's last ended turn and goes away when the next turn
starts. The raw stop also rides `runtime.updated` deltas as
`turnTrigger.stop` (`bee.lastTurnTrigger.stop`). `accountPin` is the pin that
applies to the bee's tags and parents. After an explicit move it can differ
from `bee.account`.

`turnStop` is not only for agy: a failed Codex turn sets it with
`provider_error` (see [Failed Codex turns](./README.md#failed-codex-turns)).

Accounts: `account.get` adds `rateLimit: {at, resetsAt: number | null, beeId,
generation} | null`, `pins: AccountPin[]` and `agyAuthMethod` (`oauth-personal`,
`oauth-business`, `gemini-api-key`, `agent-platform` or `null`) for agy
accounts. `account.list` adds `rateLimits: {[accountId]: AccountRateLimit}`,
`pins` and `agyAuthMethods: {[accountId]: method | null}` when it lists agy
accounts. The limit clears when a turn on the account succeeds. Each change to
these fields re-publishes the account as `account.put` on the watch stream:
setting or clearing a pin (the old and the new account on a re-pin), a held rate
limit, and the limit clearing. The method is
read from `honeybee-auth.json`; no key or token is returned.

Pins: `account.pin.set {scope, id, account, idempotencyKey?}` returns `{pin}`;
`account.pin.clear {scope, id, idempotencyKey?}` returns `{cleared}`;
`account.pin.list {scope?, id?}` returns `{pins}`. `AccountPin` is `{scope, id,
harness: "agy", account, setAt}`. A non-agy account is refused with
`harness_mismatch`.

Errors: `agy_account_required` (spawn, `champion.start`, `bee.handoff`,
`bee.import` and `account.admission.acquire` with no account to use, and a
held start of an agy bee stored without an account; the message names the
fix); `agy_native_import_refused` (`account.import` for agy, and
`account.add --import-existing` that would copy the computer's own agy
sign-in); `agy_native_unsupported` (`account.add --native` for agy, until
HON-54); `invalid_request` for `rr` or `auto` on an agy move
(`bee.swapAccount`). The bee
view adds `accountRequired` for an agy bee with no account.

Capabilities: `agy.acp.v1`, `agy.mcp_config.v1`, `agy.system_prompt.v1`,
`agy.auto_account.v1`, `agy.turn_stop.v1`, `agy.account_pin.v1`.

Leases of agy accounts are covered under [Leasing](#leasing-accounts-to-other-nodes).

## Leasing accounts to other nodes

The node that owns an account (its authority) can lend it to another node, a
satellite. Normally the Apiary lease grid drives this. The verbs are:

```sh
hive account lease grant <id> --node <nodeId> [--ttl-ms <ms>] --json   # on the authority
hive account lease batch --file items.json --json                      # grant / install / release in bulk
hive account lease install --file payload.json                         # on the satellite
hive account lease remove <id>                                         # on the satellite
hive account lease export <id> --json
```

- `lease grant` mints the account's material for one named node and returns
  the complete `lease install` payload for it. The lease window is 36 hours by
  default and at most 30 days. Granting again with the same share and epoch and
  a later expiry renews the lease.
- A lease never carries the refresh token. For Claude and Cursor it carries an
  access token. For agy it carries the Google sign-in with its refresh token
  blanked, or the API key, or the service account key. A Google sign-in with 20
  minutes or less left is first refreshed by agy itself, in a scratch home.
  `account.lease {minTtlMs}` can raise that floor, up to 45 minutes. A refresh
  that does not give more than 20 minutes is refused with `lease_unavailable`.
  Agent Platform accounts that use user ADC (a refresh grant) are not leased.
- When `lease install` brings changed files for a leased agy account, the
  satellite stops that account's live agy runtimes (`stopped_by_system`, reason
  `lease_rotated`) so that they restart on the new token. The stop waits until
  the bee is idle with no waiting mail, unconfirmed delivery, held turn,
  pending reconnect or background work. A bee in a move or handoff is left
  alone. The next message starts the bee again.
- A leased account cannot log in, capture or be granted on the satellite.
  Those are refused with `account_leased`; ask the authority for a renewal
  instead.
- `account credentials status` reports a credential generation. Each new
  credential raises it, which is how satellites know to renew.
- `hive account restored <selector>` is for a credential that was written into
  the account home outside the daemon, such as a leased credential on a
  satellite. It checks that the credential is present and unexpired, then
  resumes the account's interrupted bees (see below).
- `account.lease.remove {id, ifUnreferenced: true}` refuses with
  `account_referenced` while anything still depends on the leased copy (see
  [what counts as a reference](#what-counts-as-a-reference)), and deletes
  nothing. The check runs at the start, and again in the same transaction
  that revokes the lease. That transaction commits before any Keychain item
  or file is removed. Without the flag, removal works as before. Daemons that
  have it advertise `account.lease.remove.ifUnreferenced.v1`.
- A guarded removal also retires the grant on this node. A later
  `account.lease.install` of the same share at a lower epoch, or at the same
  epoch without a later expiry, refuses with `account_lease_conflict`
  (`details.reason: "lease_retired"`). A replayed grant therefore never
  restores the credential. A newer grant (later expiry or higher epoch) from
  the authority still lends again: stopping renewals is the authority's job,
  not the satellite's. Capability `account.lease.remove.retiresGrant.v1`.
  The retired floor is kept per share id, so reinstalling the share under
  another local id is refused too, and retiring a second share never moves
  the first one's floor. The floor only rises. Installs and removals of one
  share run one at a time across local rows, so an install that checked the
  floor never publishes after a removal retired the share in the meantime
  (capability `account.lease.shareSerialized.v1`).
- The guarded removal records the cleanup it owes (Keychain item and files)
  in the same transaction that revokes the lease. If the cleanup fails or a
  crash cuts it off, the daemon retries it at the next boot. Until it is
  done, `account.remove` and `account.lease.install` of that id refuse with
  `lease_unavailable` (`details.reason: "lease_cleanup_pending"`), so the
  row is neither deleted nor reused under half-removed material.
  Capability `account.lease.remove.cleanupJournal.v1`.
- `account.backfill` never binds a bee to a leased account whose lease is
  revoked, unknown or being written. Such matches are listed in `refused`
  with a code. Capability `account.backfill.leaseFenced.v1`.

## Removing an account and moving a session

`account.remove {id}` refuses with `account_referenced` while anything still
depends on the account. The error's `details` are
`{beeIds: string[], claimIds: string[]}`, so callers never parse the message
(capability `account.referenced.data.v1`).

### What counts as a reference

`account.remove` and the guarded lease removal use one query. It counts:

- bees in any lifecycle bound to the account;
- unbound older bees whose harness home is the account home (the bees
  `account.backfill` would bind);
- bees whose live runtime generation still runs on the account: one admitted
  on its credential, one that a swap moved away and that has not exited yet,
  or one launched with the account home as its credential home. The home is
  recorded at launch from the spawn spec the process receives, with a
  relative home resolved against the launch cwd, so an agent alias, a
  symlinked, relative or agent-configured home, or a later `bee.setEnv` does
  not hide it. A generation adopted from a daemon that kept no current
  (version-stamped) launch record counts for every account with a home
  variable, but only while its process is proven to be the launched one: the
  bound process identity matches, or for an older row the pid is live with
  the recorded start time and its command line is this generation's HSR
  runner, so an unrelated process that reused the pid never counts. The daemon checks at boot and every second; a
  dead or unproven generation counts for none, so it never blocks removal
  (capability `account.references.effectiveHome.v1`). Central credential
  `enable` and `disable` refuse while any such generation is live;
- bees with a handoff in flight to the account, or from it while the source
  stops (a handoff also checks, when it switches, that its destination still
  exists and its lease is not revoked);
- live admission claims (`claimIds`);
- a `bee.import` that has resolved the account and not yet committed its bee
  (in `beeIds`, capability `bee.import.accountHold.v1`). The imported bee
  and its admission claim commit in one transaction, so an import never
  leaves a bee without its claim.

Daemons that count all of these advertise `account.references.inflight.v1`.

### The credential backup

The account row is deleted in the same transaction that records the intent
to forget its disabled central credential backup. The backup files are
touched only after that commit. A refusal keeps the backup. A forget that
fails or is cut off by a crash stays recorded. The daemon finishes it at the
next boot, unless an account added later under the same id has its own
credential authority (capabilities `account.remove.keepsBackupOnRefusal.v1`
and `account.remove.journaledBackupForget.v1`).

With an `idempotencyKey`, the removal and its receipt commit together and
the forget runs after that commit. A retry with the same key after the row
is gone returns the stored receipt (`deduped: true`), not
`account_not_found`. The delete transaction re-reads the account row (the
same incarnation) and its lease state, so an account replaced, or a lease
changed, while the login worker shut down is never deleted on stale checks.
Capability `account.remove.receiptReplay.v1`.

### Exact ids for cleanup

`account.credentials.enable`, `account.credentials.disable`,
`account.credentials.refresh`, `account.remove` and `account.lease.remove`
take `exactId: true`. With it, `id` must equal an existing account id
exactly; a label or alias never matches, and anything else is
`account_not_found`. `account.remove` also refuses if the row was removed
and added again during the call. `account.lease.remove` with `exactId`
refuses a missing id instead of reporting `disposition: "absent"`. Use it
for automated cleanup and rollback (including `enable` as a rollback), so a
job never acts on a different account that now answers to the same
selector. Capability `account.exactId.v1`.

### Pinned incarnation

`account.remove`, `account.credentials.enable` and
`account.credentials.disable` take `ifAddedAt: <addedAt>`, the row's
`addedAt` as `account.get` returns it. Unless the row is still that
incarnation, they refuse with `account_not_found`, with `details: {id, addedAt}`
holding the row's actual `addedAt` (`null` if there is none), and change
nothing. `account.remove` checks it in the delete transaction. The credential
verbs check it as the credential operation starts, and `account.remove`
refuses while that operation runs, so the row cannot be replaced under it.
Record `addedAt` when a removal job starts: a retry after a lost reply then
never touches an account re-created under the same id. Capability
`account.ifAddedAt.v1`.

### Removing a slot that was never signed in

`account.remove {ifNeverSignedIn: true}` removes the account only if it was
never signed in. Inside the delete transaction it refuses with
`account_signed_in` (`details: {id, reason}`) when:

- the account has a `lastLoginAt` (`last_login`);
- it holds any credential: files in its home or vault, a native or leased
  login, or a central credential authority (`credential`);
- anything references it (`referenced`, with `beeIds` and `claimIds`).

Use it to clean up abandoned sign-in slots. A sign-in that completes while
the removal runs makes it refuse instead of deleting the new login.
Capability `account.remove.ifNeverSignedIn.v1`.

### Expected source

`bee.swapAccount {ifAccount: <id> | null}` refuses with `account_changed`
(`details: {beeId, account}`, the account the bee is actually on) unless the
bee is bound to exactly that account (`null`: unbound). The check runs up front
and again inside the rebind transaction; the bee is left untouched. A batch
move therefore never overwrites a single-session switch or automatic recovery
that landed after it read the bee. Capability `bee.swapAccount.ifAccount.v1`.

### Swapping only between turns

`bee.swapAccount {beeId, account, whenIdle: true}` refuses with `bee_busy`
(`details: {beeId, runtimeState, reason}`) unless the bee is quiet. The bee
is left untouched and nothing is rebound. Quiet means:

- the current runtime is idle or stopped (`runtime_working`);
- no turn is open: a delivery opens the turn when the message is marked
  delivered, before the runtime reports it (`turn_open`);
- no delivery is written but unconfirmed, or of unknown outcome
  (`delivery_in_flight`);
- no stop, revive, spawn, wake, archive or delete is queued or running
  (`lifecycle_pending`).

The daemon first applies the driver observations it has not processed yet.
It checks again inside the rebind transaction. The stop that follows waits
for the turn to end, so a turn that starts after the swap is never cut off.
Without the flag, a swap works as before. Daemons advertise
`bee.swapAccount.whenIdle.v1`, and `bee.swapAccount.whenIdle.fencedStop.v1`
for the quiet rules and the waiting stop.

Once the stop is dispatched, the bee stays `bee_busy`
(`details.reason: "stopping"`) until the daemon observes the old
generation exit, so a second swap cannot be admitted on top of the first.
The stop also fences new turns: mail that arrives after the swap carried
the session is held for the next generation instead of being delivered to
the one being retired, so no turn is lost from the resumed history. A bee
that was never bound but uses an account home (a legacy bee) has that
account captured before the rebind and recorded as the retiring account,
so it stays referenced until the old generation exits (in any swap). Capability
`bee.swapAccount.whenIdle.fencedTurns.v1`.

### Follow-ups

Known gaps, none of them blocking:

- A lease cleanup or credential forget cut off by SIGKILL needs a second boot
  to finish.
- A shadow import can race a removal that is waiting; the import is refused
  safely.
- A reverted model change can leave a stale `stopping` state.
- `account.remove {ifNeverSignedIn}` leaves the Antigravity (agy) token file
  behind.
- Two incarnations added in the same millisecond share an `addedAt`, so
  `ifAddedAt` cannot tell them apart.

## Credential status and central ownership

```sh
hive account credentials status <account> [--json]
hive account credentials enable <account>
hive account credentials refresh <account>
hive account credentials disable <account>
```

These opt-in commands make Honeybee the sole owner of an account's rotating
refresh token. Honeybee keeps the refresh chain in a private authority and
publishes access-only copies to local runtimes and leases. They support Claude,
Codex, first-party Grok OIDC and Muse accounts. Every other account keeps its
harness's own refresh behaviour.

- `status` reports the phase, the credential generation and the expiry, without
  secrets.
- Stop the account's local bees, including idle ones, before `enable` or
  `disable`.
- Grok needs exactly one `https://auth.x.ai::<client-id>` entry. API keys and
  mixed scopes are refused.
- To recover a Codex or Grok account, run `disable`, log in natively, then run
  `enable`. A Claude account can log in again in place.

See [central credentials](claude-central-credentials-pilot.md) for ownership,
recovery and acceptance checks.

## Troubleshooting refusals

### A spawn is refused with `account_auth_needed`

An account that cannot authenticate on this node is never picked. These
accounts are skipped:

- status `auth_needed`, or no primary credential;
- an empty or malformed credential document;
- a Claude token past expiry whose refresh token is blanked (a stale satellite
  lease);
- an agy Google sign-in whose token file cannot be read, a local one with no
  refresh token, or a leased one within 5 minutes of expiry;
- a local Cursor sign-in whose `exp` cannot be read;
- a local Cursor sign-in past its `exp`, once a re-capture from Cursor's login on
  this computer has failed (`account_credential_expired`). A Cursor token that
  expired with no re-capture since is admitted: activation re-captures it, then
  starts or holds the bee.

The check looks at the copy a runtime would read: the home when it is populated,
else the vault copy that activation installs. With no usable account, the spawn
is refused with `account_auth_needed` instead of placing a bee that would crash
at `/login`.

The same check applies to an explicit `--account`, allocator claims,
`bee swap-account` and every runtime start (revive, a send to a stopped bee,
reconfigure). A start whose account has become unusable is held, with its mail
still queued, until a login or a lease restores the account. While the account
is `auth_needed`, the daemon checks its credential again at once, then after
30 seconds, doubling the wait up to every 15 minutes. A sign-in refreshed
outside Honeybee therefore releases the start without waiting for the limits
sweep.

A native account (this computer's own sign-in) that is `auth_needed` is also
polled for a new sign-in, every 15 seconds by default (`accounts.nativeAuthPollMs`;
0 disables it). The daemon asks the harness CLI, so no `hive account restored`
is needed after you run `claude auth login` or `codex login`. The polling
slows down to every 15 minutes at most. While the sign-in is known to be
absent, the held start is not re-verified. `account restored` and
`account import` on a native account also re-check the sign-in first, and
`account import` of an `auth_needed` native account clears it when the sign-in
is back.
`--only-account <id>` (repeatable) limits `auto` / `rr` to a list of accounts.

### A bee stopped with "Not logged in · Please run /login"

A turn cut off by an authentication failure continues on its own once the
account's credential works again on the node. Any of these clears `auth_needed`
on the account's bees and sends each interrupted bee exactly one continuation:
a completed login, a capture, the daemon's own token refresh, or a readable
limits probe.

- If none of the turn ran, the original message is delivered again. Otherwise
  the bee gets one short continue message from `hive:auth-resume`.
- A bee you stopped or archived is left alone. A bee whose continuation already
  failed on a credential is not resumed a second time on that credential.
- A readable limits probe clears `auth_needed` on every bee of the account,
  including bees with no interrupted turn. A bee that still cannot authenticate
  sets it again on its next turn.
- After `hive account credentials disable`, a login or capture does not resume
  the account's bees. `credentials enable`, or the next readable limits probe,
  does. This keeps the bees from waking on the native refresh chain while it is
  being handed back.

`hive account interruptions [<selector>]` lists the interrupted turns and what
became of them.

### A paused account

```sh
hive account pause <selector> [--by operator|quota|lease] [--owner <id>]
hive account unpause <selector> [--force]
```

A pause has an owner. `--by` records who holds it: `operator` by default, while
`lease` and `quota` need `--owner`, for example the Apiary lease id.
`account list` shows it as `paused(lease:<id>)`, and the account row carries
`pausedBy`, `pausedOwner` and `pausedAt`. `unpause` lifts only the caller's own
pause. A pause held by someone else is refused with `account_pause_owned`, which
names the holder. `--force` takes over a pause or lifts it regardless.

### Login or capture refusals

| Reason | Meaning |
|---|---|
| `different_account` | The credential belongs to another user than the account holds. Sign in as the right user, or pass `--replace-account`. |
| `identity_unverified` | Honeybee cannot tell which user the credential belongs to. Pass `--replace-account` if it is the right one. |
| `credential_stale` | Cursor: the sign-in on this computer is expired or was just rejected. Sign in to Cursor again. |
| `no_credentials_to_import` | `add --import-existing` found nothing; the message lists every path checked. |
| `account_leased` | The account is leased from another node; ask its authority for a renewal. |
