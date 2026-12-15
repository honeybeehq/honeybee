import { blue, bold, cyan, dim, gray, honey, yellow } from "./style.ts";

type Row = [cmd: string, syn: string, desc: string];
type Group = { title: string; rows: Row[] };

export const GROUPS: Group[] = [
  {
    title: "Spawn & run",
    rows: [
      ["spawn", "<name> [agent]", "start a bee (supports claude-gmail, codex-auto, claude-rr; exact --account wins)"],
      ["spawn", "<name> inbox", "mailbox-only bee (alias: stub): an address with no model, account, or wake"],
      ["x", "<name> <prompt…>", "spawn + first send, fire-and-forget (--agent/--account/--cwd…)"],
      ["run", "<name> -p <prompt>", "spawn, send, wait, print the reply, archive (--keep skips)"],
      ["fork", "<bee> [--name n]", "copy a conversation; no instruction or requested compaction"],
      ["thread-fork", "<bee> [--name n]", "durable conversation copy with a pinned history boundary (local Codex HSR)"],
      ["thread-handoff", "<bee> --instruction <text>", "fork, compact with the instruction, then continue; preserves the source"],
      ["thread-operation", "get|retry <operation-id>", "read progress or recover a failed thread operation on its existing successor"],
      ["handoff", "<bee> --to <agent> [--model m]", "SAME bee, fresh provider thread seeded with a context summary; cross-family ok (codex → claude)"],
      ["handoff", "get <id> | status <bee>", "read a handoff receipt (phase, context, failure)"],
    ],
  },
  {
    title: "Message",
    rows: [
      ["send", "<bee> <message…>", "mailbox insert; --urgency now|next|idle; --sender-kind automation for scripted notices; --wait blocks on delivery"],
      ["ask", "<question…>", "(from inside a bee) ask the operator; the answer returns as mail"],
      ["answer", "<question-id> <answer…>", "answer an open question (also: question answer …)"],
      ["question", "list [--bee b] [--open]", "list questions"],
      ["seal", "<title> [--body t]", "record a seal · seal list [--bee b] · seal get <id>"],
      ["action", "report <id> --attempt n --token t …", "(from inside a bee) report an action's outcome: --succeeded [--output k=v] | --failed | --ask q | --progress n"],
      ["action", "enqueue <bee> <kind> [--input k=v]", "append to the bee's action queue (commit, land, archive, …) · list · get · definitions"],
      ["action", "cancel|retry <id> · pause|resume <bee>", "queue controls (cancel pending or failed, retry failed, pause releases) · complete <id> · reorder <bee> <id>…"],
      ["buz", "send <bee> -p <body>", "v1 compat: a mailbox send (tiers map onto urgency)"],
      ["buz", "inbox [bee]", "v1 compat: the mailbox (defaults to self inside a bee)"],
      ["task", "add <list> -p <title>", "append a micro-task (bee:<id> or shared:<name> or a bare bee)"],
      ["task", "ls|show|start|done|block|cancel", "list / inspect / transition (block -p reason)"],
      ["task", "claim|mv|edit|lists", "claim shared work, reorder, edit, enumerate lists"],
      ["task", "supply <bee> [--on|--off]", "auto-feed pending auto tasks via mailbox when idle"],
    ],
  },
  {
    title: "Observe",
    rows: [
      ["list", "[--all|--archived [--limit n [--after cursor]]]", "all bees with state; --limit pages archived bees, newest archived first (aliases: ls, ps)"],
      ["view", "<bee>", "one bee, with env key names only"],
      ["mailbox", "<bee> [--since id] [--unread]", "queued + delivered mail; --since/--unread for pollers"],
      ["ack", "<bee> <id>|--all", "mark a mailbox-only bee's mail read through <id>"],
      ["mail", "resolve <bee> <id> --resend|--drop --register", "resolve a held delivery without the Apiary app (needs rpcLocalTrust.requireObservationCaller: true in config.json)"],
      ["commands", "<bee>", "command queue for a bee"],
      ["children", "<bee>", "bees this one spawned or forked"],
      ["transcript", "<bee> [-n n] [-f]", "session log as readable turns (alias: tx); -f/--follow streams"],
      ["tail", "<bee> [-n n] [-f]", "recent output; -f/--follow streams (--raw = verbatim log)"],
      ["last", "<bee> [--seal]", "the most recent assistant message (fallback: latest seal)"],
      ["wait", "<bee>", "block until the bee is idle/stopped with no queued mail"],
      ["events", "[--bee b] [--kind glob]", "audit-row tail (the ledger of every write)"],
      ["here", "[--json]", "this process's own bee (the HIVE_BEE_ID stamp)"],
      ["usage", "[account]", "provider 5h/weekly/fable windows per account (alias: limits)"],
      ["watch", "[--bee id]", "whole-node change stream (snapshot + seq deltas)"],
      ["health", "", "daemon liveness + i1 violations"],
      ["harnesses", "", "per-harness executable facts (path/source/version) as the daemon resolves them"],
      ["deploy-info", "", "protocol / versions / paths"],
      ["runtime", "status|list", "installed runtime versions, current/previous, journal, store schema, trusted release keys"],
      ["runtime", "install <archive> --descriptor <release.json> --signature <release.json.sig>", "verify a signed release and unpack it into ~/.hive/runtime/<sha> (nothing is activated)"],
      ["runtime", "activate <sha>", "swap to an installed version: census of live bees, retarget current, restart the service; bees keep running"],
      ["runtime", "probe", "the last swap's result (every bee in the census adopted), a stub canary bee in a fresh Cell, the degraded count"],
      ["runtime", "prune [keep]", "remove installed versions beyond the newest `keep` (default 5), never current or previous"],
      ["human-ref", "status|enroll <receipt.json>", "installation identity and permanent reference enrollment"],
      ["human-ref", "registry init|status|reserve <installation-id>", "explicit fleet namespace registry (one per fleet)"],
    ],
  },
  {
    title: "Manage bees",
    rows: [
      ["stop", "<bee>", "end the runtime; the bee stays active"],
      ["revive", "<bee>", "generation N+1; optional replacement args after --"],
      ["archive", "<bee>... | -", "file bees (ids/names, or one per stdin line); --tree adds descendants; --dry-run; --force archives working bees"],
      ["unarchive", "<bee>", "return an archived bee to active"],
      ["delete", "<bee>", "remove the bee and owned durable data"],
      ["reconnect-tools", "<bee> [--command-id id]", "reconnect native tools in the same session; read durable status"],
      ["interrupt", "<bee>", "stop the current TURN, keep the runtime (idle = no-op)"],
      ["rename", "<bee> <new-name>", "rename (names are labels; the id is the identity)"],
      ["tag", "<bee> [--add t]...", "edit tags (apiary:* tags are Apiary's: refused from inside a bee)"],
      ["bee", "set-args <bee> -- <args…>", "per-bee harness args; applies on the NEXT runtime"],
      ["bee", "args <bee>", "show layered args"],
      ["set-model", "<bee> <model> [--apply]", "next-runtime args; --apply requests an atomic idle restart"],
      ["cell", "capture <bee> --onto <b>", "land the cell's commits onto an origin branch"],
      ["cell", "remove <bee> [--force]", "delete the cell (dirty guard) + delete the bee"],
      ["cell", "exec <cellId> -- <argv>", "sandboxed retained-Cell exec"],
      ["cell", "retained-remove <cellId>", "delete a retained Cell without deleting the bee"],
      ["cell", "gc [--apply] [--measure]", "plan (or apply) Cell disk retention: what would be reclaimed and why the rest is held; --measure walks every Cell's bytes"],
      ["cell", "spawn-times [--since 7d]", "median and p90 Cell spawn time per phase on this machine, warm-pool vs cold provision and copy-on-write vs cold copy"],
      ["cell", "evict <bee> [--force]", "reclaim one bee's Cell directory now; the bee, transcript and cwd stay"],
      ["cell", "move <bee> --cwd <dir>", "same-node Cell→checkout move; infers current placement and repo facts"],
      ["cell", "move-get <moveId>", "read a Cell→checkout move receipt"],
    ],
  },
  {
    title: "Accounts",
    rows: [
      ["account", "list [--harness h]", "accounts + latest limits · get <selector> (exact or unique fuzzy)"],
      ["account", "add <harness> <label>", "create an account [--id id] [--home dir] [--penalty n]"],
      ["account", "remove|pause|unpause <selector>", "lifecycle · penalty <selector> <0-100> · ceiling <selector> <1-100|off>"],
      ["login", "<account>", "sign in (browser / code / API key — driven from this terminal; --no-wait just starts it)"],
      ["account", "capture <selector>", "snapshot an already-authenticated home/provider credential into the vault"],
      ["account", "lease grant <id> --node <nodeId>", "mint one account for another node (--share, --epoch, [--ttl-ms], --out material.json, --json; needs the registered local authority or --register) · lease batch --file items.json"],
      ["swap-account", "<bee> <account>", "move a bee to another account of the SAME harness"],
      ["account", "limits [<selector>]", "refresh + show provider limits (feeds auto; rr uses registration order)"],
      ["account", "import [--root ~/.hive]", "import the old vault · account backfill [--dry-run]"],
      ["gateway", "register <url> [--name apiary]", "register the Apiary MCP endpoint; Honeybee writes gateways/<name>.json and seeds every home with it · gateway list"],
      ["skills", "install <dir>", "install a content-hashed skill tree into every Honeybee-owned home · skills status"],
    ],
  },
  {
    title: "Templates",
    rows: [
      ["template", "run <name> [input…]", "spawn from a daemon-owned preset (--wait or --attach)"],
      ["template", "list|get|inspect|put|delete|…", "rows are truth, files are packages"],
      ["packages", "import-local [--dir d]", "import ~/.hive templates"],
    ],
  },
  {
    title: "Daemon",
    rows: [
      ["daemon", "run", "run the daemon in the foreground"],
      ["daemon", "install|uninstall|start|stop|restart|status", "platform service + liveness"],
      ["completion", "<bash|zsh|fish>", "print a shell completion script (eval to install)"],
    ],
  },
];

/** Operator-facing binary name. After WP7 freeze, plain `hive` IS this CLI. */
export const BIN = "hive";

function invocation(name: string, syn: string): string {
  return `${BIN} ${name}${syn ? ` ${syn}` : ""}`;
}

function renderRow([name, syn, desc]: Row, width: number): string {
  const plain = invocation(name, syn);
  const colored = `${cyan(BIN)} ${cyan(name)}${syn ? ` ${gray(syn)}` : ""}`;
  const padded = colored + " ".repeat(Math.max(0, width - plain.length));
  return `  ${padded}   ${dim(desc)}`;
}

export function helpText(version = "v2"): string {
  const width = Math.max(...GROUPS.flatMap((g) => g.rows.map(([name, syn]) => invocation(name, syn).length)));
  const sections = GROUPS.map((g) => `${bold(yellow(`${g.title}:`))}\n${g.rows.map((row) => renderRow(row, width)).join("\n")}`).join(
    "\n\n",
  );

  const head = `${honey(bold("hive"))} ${dim(version)}  ${dim("— durable AI agent sessions")}`;
  const usage = `${bold(yellow("Usage:"))}
  ${cyan("hive")} ${gray("<command> [args]")} ${dim("[--data-dir d] [--socket s] [--json]")}

  Mutations go through the daemon (RPC). Reads fall back to the read-only
  store when the daemon is down — that output is clearly labeled STALE.
  ${dim("(--idempotency-key on any mutation: a replayed key returns the original outcome, marked deduped.)")}
  ${dim("(`hive v2 …` still works — it is the same CLI.)")}`;

  const bees = `${bold(yellow("Bees:"))}
  ${blue("agy")}, ${blue("claude")}, ${blue("codex")}, ${blue("grok")}, ${blue("muse")}, stub — or any agent the node has configured
  ${dim("resolve a bee by handle (CL.a3f2), unique name, or uuid prefix (3+ chars)")}
  ${dim("urgency: now = interrupt then deliver; next = next accept point (default); idle = after the turn")}`;

  return `${head}

${usage}

${sections}

${bees}
`;
}
