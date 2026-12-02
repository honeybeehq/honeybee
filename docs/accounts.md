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
that login, and it stays signed in.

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

## Per-harness notes

### Claude

- One method: `claude-oauth`. Approve access in your browser, then paste the
  code it shows. This works from a browser on another computer.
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

### agy (Google Antigravity CLI)

Each agy account keeps its sign-in in its own home, under
`.gemini/antigravity-cli/`. `AGY_CLI_FORCE_FILE_TOKEN_STORAGE=1` makes agy write
its login there; without it agy would use one macOS Keychain item for every
sign-in.

A session runs as `agy acp --gemini-dir <account home>/.gemini` with the
person's own `HOME`. agy then keeps all of its own files (sign-in, config,
skills, MCP tool schemas, conversations) in the account home, and everything
else in the session (git, gh, ssh, package caches, the `hive` command) reads the
person's home. A bee whose stored environment still names the account home as
`HOME`, from before this arrangement, runs the same way.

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

Gemini accepts only a subset of JSON Schema in tool declarations, so one MCP tool
with, say, an array that has no `items` fails the whole turn with
`INVALID_ARGUMENT (code 400)`. Every stdio MCP server Honeybee hands agy in
`session/new` therefore runs behind a small filter started with the daemon's
node: `node -e <filter> -- <server command> <args>`. The server keeps agy's
stdin and stderr. Only the `tools/list` reply is rewritten:
- An array with no `items` gets `items: {}`.
- Local `$ref`s are inlined.
- `oneOf` becomes `anyOf`, `allOf` is merged, `const` becomes `enum`, and a
  type list becomes `nullable` or `anyOf`.
- Anything outside the Vertex Schema subset (`$schema`, `additionalProperties`,
  unknown formats, non-string enums, …) is dropped.
Every other line passes through unchanged. The filter adds about 25 ms to a
server's start and about 0.03 ms to a tool call.

agy evicts the largest MCP tools once all servers' tool definitions, skills and
plugins together pass one shared budget, and over ACP an evicted tool is gone.
So the filter (and the http bridge below) also limits what a server lists:
- A server that marks no tools and whose tools total 1,500 bytes or less is
  listed whole.
- A server that marks tools with `_meta: {"honeybee/direct": true}` lists those
  tools directly, up to 11,000 bytes. A server that marks none lists its
  smallest tools, up to 1,500 bytes. The mark is removed before agy sees it.
- Every other tool is reached through two tools the filter adds: `tool_search`
  (`{query}`) answers the best matches with their descriptions and input
  schemas, within 8,000 bytes, and `tool_call` (`{name, arguments}`) runs one
  and returns the server's own answer unchanged.

An agy bee also takes `--mcp-config <file>` in Claude's format, the per-bee file
Apiary writes (daemon capability `agy.mcp_config.v1`). The flag never reaches
agy. At `session/new`, each entry is handled by type:
- A stdio entry runs behind the same filter.
- An `http` entry runs through a small stdio bridge, `node -e <bridge> -- <file> <server name>`,
  because agy accepts only stdio MCP servers over ACP. The bridge sends each
  request as a Streamable-HTTP POST, keeps `Mcp-Session-Id` and the protocol
  version, reads JSON or SSE replies, sanitises `tools/list`, and closes the
  session when agy goes away.
- An `sse` entry is refused and logged as `agy.mcp_config.refused`.
The bridge reads the headers (the token) from the file itself, so they appear in
no argv, environment, ACP message or log. `${VAR}` in a header is filled in from
the bridge's environment.

The bridge runs on the daemon's own node, `process.execPath`. It connects only
to a loopback `http` URL (`127.x.x.x`, `localhost` or `[::1]`, without
credentials), and refuses anything else both when the file is read and inside
the bridge. It never follows redirects. Every request agy makes gets an answer:
- a slow server gives `no answer within <ms> ms` (default 10 minutes,
  `HIVE_AGY_MCP_BRIDGE_TIMEOUT_MS`);
- a refused or dropped connection gives `request failed (<code>)`;
- an HTTP error gives `HTTP <status>`;
- a reply that ends without the answer gives `…without answering this request`;
- a crash of the bridge itself answers every waiting request before it exits.

If the server has forgotten the session (`404` after a kernel restart), the
bridge replays agy's own `initialize` and `notifications/initialized` once and
retries. On `401` it re-reads the config file once, which picks up a rotated
token, and retries. A second failure is answered with an error naming the
reason. Only lines with a `method` count as requests; agy's answers to
server-initiated requests are passed to the server and never answered by the
bridge. When agy closes the bridge, it waits at most 3 seconds for calls still
in flight, closes the session and exits.
Errors are redacted: the configured header values never appear in them, and an
unreadable config file is reported without its contents.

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

The background limits sweep only checks that the account's files are present.
It never runs agy. `hive account verify <selector>` runs one sign-in check
(`agy models` in the account home), which also lets agy refresh its Google
token. A signed-out account is otherwise learned from a session's own auth
error: the bee is flagged `auth_needed` and so is the account. A lease mint
still refreshes a Google sign-in that is near expiry (see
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

agy has no limits source, so Honeybee learns a rate limit only from the end of
a turn. A prompt that ends with a JSON-RPC error that has code 429, a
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
`UNAUTHENTICATED` also flags `auth_needed`. Prose that merely mentions such an
error, or a reply with anything around the envelope, is a normal turn.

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
  blanked, or the API key, or the service account key. A Google sign-in that is
  less than 10 minutes from expiry is first refreshed by agy itself, in a
  scratch home. Agent Platform accounts that use user ADC (a refresh grant) are
  not leased.
- A leased account cannot log in, capture or be granted on the satellite.
  Those are refused with `account_leased`; ask the authority for a renewal
  instead.
- `account credentials status` reports a credential generation. Each new
  credential raises it, which is how satellites know to renew.
- `hive account restored <selector>` is for a credential that was written into
  the account home outside the daemon, such as a leased credential on a
  satellite. It checks that the credential is present and unexpired, then
  resumes the account's interrupted bees (see below).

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
