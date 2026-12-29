<p><img src="brand/strata-u2.iconset/icon_128x128@2x.png" alt="Honeybee icon: stacked glowing hex plates in a dark slab" width="96" height="96"></p>

# honeybee

`honeybee` is a small cockpit for interactive AI bees. Its CLI is `hive`.

See the [Apiary–Honeybee compatibility matrix](./compatibility.md) for
generated release reports, recommended pins, current support, and the meaning of
pending results.

It keeps durable bee sessions on top of Claude, Codex, Grok, Muse, Agy, or any agent the node has configured. Each node has one daemon that owns a single SQLite store; the CLI is a thin client that sends mutations over versioned RPC. When the daemon is down, reads fall back to the store and are labeled STALE.

## Usage

```sh
npm install
npm run build
npm link

hive daemon install       # platform service; `hive daemon run` runs it in the foreground
hive spawn reviewer claude --cwd ~/Projects/foo
hive send reviewer "Please inspect the repo and propose a plan. Do not edit."
hive tail reviewer -f
hive wait reviewer
hive last reviewer
hive transcript reviewer
hive list
hive stop reviewer        # end the runtime; the bee stays active
hive archive reviewer     # file it; sending to it unarchives it
hive delete reviewer      # remove the bee and its owned data
```

`hive spawn <name> [agent]` takes a name first, then the agent. `--account <selector|auto|rr|none>` picks an account; `agent-auto` and `agent-rr` are shorthands. Run `hive --help` for the full command list.

Accounts (adding, signing in, per-harness notes, leasing, refusals) are covered in [accounts.md](./accounts.md).

One-shot:

```sh
hive run reviewer -p "Review this frontend for polish. Plan only." --cwd ~/Projects/foo
hive x fixer "Fix the failing test in ids.ts" --agent codex
```

`hive run` spawns, sends, waits, prints the reply, and archives the bee (`--keep` skips the archive). `hive x` spawns and sends the first message, then returns without waiting.

## Messages

`hive send` inserts into the bee's mailbox whether or not its runtime is up; a stopped bee is woken to receive it. Archiving cancels the bee's queued wakes: mail still queued when it is archived waits until the next send unarchives and wakes it. Only human, operator and peer mail unarchives a bee; automated notices (`senderKind: automation`, Apiary automation kinds, delivery receipts, auth/quota resume) queue on an archived bee without unarchiving or waking it. `--urgency` controls when mail is delivered:

- `now`: interrupt the current turn, then deliver.
- `next`: at the next accept point (default).
- `idle`: after the turn ends.

A send is attributed to its caller. A CLI send from inside a bee uses `HIVE_BEE_ID` (or `HIVE_SESSION_ID`), and the daemon attributes any process a bee's runtime started to that bee, whatever `--sender` says. Without a session identity, a CLI send is attributed to the operator; scripted notices pass `--sender-kind automation` to get the automation envelope. Only authenticated Apiary human chat counts as human input for human-first scheduling: an operator label or `--sender-kind human` alone does not, and `hive buz send --sender-human` is refused.

`hive mailbox <bee>` shows queued and delivered mail. `hive buz send` and `hive buz inbox` remain as v1 compatibility aliases onto the same mailbox.

## Failed Codex turns

When Codex reports a bee's thread as `systemError`, or a turn fails and Codex says it will not retry, Honeybee records the failure in the bee view's `turnStop` (`reason: "provider_error"`, `stopReason: "systemError"` or `"failed"`, the error text in `detail`) and stops the runtime (`stopped_by_system`). The next message starts a new runtime generation that resumes the same thread.

A failed turn that Codex does not mark as final records the same `turnStop` but leaves the runtime up. A turn failure recognised as a sign-in or usage-limit error raises the `auth_needed` or `resource_blocked` flag instead; `systemError` stops the runtime whatever caused it. A bee with a `provider_error` stop counts as waiting for you while it is not working. A connection-loss failure that follows a Mac sleep is recorded as `sleep_interrupted` instead of `provider_error` (see [Mac sleep](#mac-sleep-held-starts-and-interrupted-turns)); the runtime is still stopped for a `systemError`.

### Codex thread open elsewhere

When Codex reports that the thread's writer lock is taken while the runtime is still `booting`, the bee gets a `resource_blocked` flag whose detail starts `thread_writer_locked:` and its runtime is stopped (`stopped_by_system`, reason `thread_writer_locked`). Honeybee restarts it after 15 s, doubling to at most 5 min, for 30 min (the default of `retry.threadLockWindowMs`). After that the detail says `retries_stopped` and only a new message or an explicit retry starts it again. One exception to the backoff: when Honeybee ended its own earlier runner and the lock episode has had at most 2 stops, the lock backoff is skipped and the ordinary boot-failure backoff applies. The flag clears when a generation boots, when a start fails for another reason, or when you stop or archive the bee.

The detail names the holder when Honeybee can find it. It looks at who has `<CODEX_HOME>/thread-writer-locks/<thread id>.lock` open, ignoring the bee's current runner and its descendants:

| Detail says | Meaning |
|---|---|
| `held by <app> (pid N) — close it there` | A process that is not a Honeybee runner of this bee. Close the thread there. |
| `held by <app> (pid N) (<reason>; not ended automatically)` | The holder looks like an earlier runner of this bee, but Honeybee did not end it: the reason in parentheses is the failed status-file or identity check (for example `missing_birth`, `pid_reused`, `hive_dir_mismatch`), or a handover, move, handoff or thread operation in progress. Stop it by hand. |
| `ended an earlier Honeybee runner that held the thread lock` | The holder was a verified live runner of an earlier generation of this bee, and Honeybee ended it (SIGTERM, then SIGKILL). |
| `holding process could not be determined` | No holder was found, or the lock path could not be worked out. |

## Mac sleep: held starts and interrupted turns

Both behaviours exist only on macOS with the native power bridge loaded; elsewhere nothing is held and no turn is marked `sleep_interrupted`. There is no config key for either: the 15 s recheck, 10 min release and 1 s sleep threshold below are fixed.

### Held automated starts

A start is held while the Mac is in a dark wake on battery: the CPU capability is on, the graphics capability is off, and the Mac reports battery power. Any other reading, including an unreadable one, is not a hold.

- **Held:** automated mail, meaning anything that is not human input. That covers automation, system and peer-bee mail and a parent's spawn prompt. It is held whatever its urgency, but only when no real turn is running. It blocks a wake or system revive only when every pending message is automated; if a human message is also pending, the start goes ahead and the automated mail waits behind it. While held, older undelivered copies of the same scheduled automation send with an identical body are cancelled and the newest is kept.
- **Not held:** human chat, paired-phone input, answers to a question, and ordinary sends from the operator or a human. Mail to a bee that is mid-turn is not held either.
- **Ends when:** the reading is no longer a dark wake on battery (full wake or AC power), or the bee has no automated mail left, or it is archived. The reading is rechecked every 15 s. If the Mac's asleep time has not grown by 1 s for 10 min the hold is released anyway, and stays released until a full-wake reading or fresh sleep.

### Turns interrupted by sleep

A turn counts as interrupted by sleep when it ends with an error that reads as connection loss (not 400/401/403/429, rate-limit, quota, auth or refusal text), or a running runtime exits as `crashed` with an exit detail that reads that way, and the Mac's asleep time grew by at least 1 s since the turn started or since its last observed activity. Codex, Claude, Grok, Kimi and Muse turn errors qualify; other harnesses qualify only through the crash exit.

A Codex bee (an agent named `codex` or one using the codex adapter) is retried once, when all of these hold: the turn was watched from its start, no model output, reasoning, tool call or file change was seen, at least one message was delivered in it, and none of those messages has been retried already. The retry re-sends the same mail as new messages. It waits under the same hold rule as automated starts (so it goes out on AC power, on an unreadable power reading and after the 10 min release), and for the stopped runtime when the thread failed. The whole retry is held, even when the original mail was human; this is the one exception to "Not held: human chat" above. A new message from the operator or a human cancels a waiting retry. The record of what was retried is cleared whenever a turn ends with no retry pending: a clean turn, any other error, a connection-loss error with no sleep measured, or an interrupted turn that is left for the person (a crash exit that is not retried clears it too). Every other case is left for the person: other harnesses, a turn that had started work, a re-adopted turn, or mail already retried.

### In the bee view

- `darkWakeHold`: `{ code: "mac_dark_wake", message, since, heldMessageIds }` while a start is held. For a waiting retry, `heldMessageIds` are the original messages. It does not change `waitingForYou`.
- `turnStop.reason: "sleep_interrupted"` with `stopReason`:
  - `sleep_retry_pending` ("Interrupted by Mac sleep; will retry after full wake"): a retry is queued.
  - `sleep` ("Stopped because the Mac went to sleep: <error>", cut to 500 characters): no retry.
- `waitingForYou` follows whether a retry is still pending, not `stopReason`. While one is pending, the interruption, idleness and unread output do not count as waiting for you; other reasons (`auth_needed`, a held runtime start, a stopped thread lock, a missing agy account, a held delivery confirmation) still do. With no retry pending, a `sleep_interrupted` stop counts once the bee is not working. That includes a `sleep_retry_pending` stop whose retry has been sent or cancelled by a new human message: it keeps that value until the next turn replaces it.

## skep

`skep` is a terminal client for the same bees. It ships beside `hive` (`dist/skep.js`) and keeps working when Apiary is down.

```sh
skep              # the live list, bees that need you on top
skep reviewer     # open one bee by handle, unique name or id prefix
```

An open bee shows its transcript, followed live, and a composer between two lines; one quiet line under it shows the bee's state, the urgency when it is not the default, how many messages wait and the latest send. Shift-Enter or Alt-Enter adds a line; the composer grows to a third of the screen, then scrolls inside itself. Alt-←/→ move a word, Ctrl-W and Alt-Backspace delete one, Ctrl-U/Ctrl-K cut to the line's start or end and Ctrl-Y puts it back, Ctrl-Z undoes (even a clear), and ↑ on an empty message brings back earlier sends. `/` and `@` open completions for commands and for paths in the bee's folder (Tab or Enter picks, Esc hides). A paste longer than six lines or 800 characters becomes one `[pasted n lines]` (or `[pasted n chars]`) chip that sends in full; Ctrl-X Ctrl-O opens it into the text. Ctrl-X Ctrl-E opens `$EDITOR`, Ctrl-X Ctrl-X interrupts the turn, Tab cycles urgency. Esc or Ctrl-L goes back to the list (Esc first closes an open view); Ctrl-C clears the message, and on an empty one, pressed twice, quits. PgUp/PgDn scroll a page, Ctrl-B/Ctrl-F half a page, Alt-↑/↓ and the mouse wheel three lines, and End or Ctrl-G follows the newest output again. Ctrl-P switches to another bee and Ctrl-N opens the next one that needs you; a draft you leave behind waits in its bee's composer. F1 shows the keys. In the list, g/G or Home/End jump to the first or last bee, PgUp/PgDn move half a page and Shift-Tab steps back through the views. The wheel needs mouse reporting, so a plain drag no longer selects text: hold Shift (Ghostty), Option (iTerm2) or Fn (Terminal.app) while you drag, or type `/mouse` to turn the wheel off. Ctrl-V pastes an image from the clipboard (macOS, or Linux with `wl-paste` or `xclip`), and pasting or dragging the path of a PNG, JPEG, GIF or WebP file up to 30 MB attaches it too. The image is copied into `.skep/attachments/` in the bee's working folder, shows as an `[image n: name]` chip, and the message carries its path; Backspace removes the chip. A send goes through Apiary when its kernel answers and straight to the daemon when it does not. `/help` lists the commands: answer the open question (`/question` lets ↑/↓ and Enter pick an option), cancel queued mail, copy the last reply (`/copy`), interrupt, stop, revive and archive. When skep cannot confirm a message landed, `/resend <n>` sends it again under the same key and `/take <n>` puts its text back in the composer. After a Honeybee update skep restarts once into the installed runtime's client.

To start a bee, press `n` in the list (or type `/new [first message]` in an open bee). The form starts on the chosen bee's harness, model and directory, or the last one skep started; type an optional first message and press Enter, and skep opens the new bee. Tab and the arrows move between fields, ←/→ picks the harness, Esc cancels.

In the list, `/` filters by name, handle, agent, folder or question (Esc clears), Tab switches between All, Needs you and Working, Ctrl-N moves to the next bee that needs you, and 1–9 open the numbered row. `?` shows every key.

skep needs a terminal; use `hive` in scripts. `--data-dir` and `--socket` pick the daemon, `--kernel-home` the Apiary kernel (default `$APIARY_KERNEL_HOME`, else `~/.apiary/kernel`). `skep --version` names the commit it was built from.

## Bee IDs

A bee resolves by handle (`CL.a3f2`), unique name, or uuid prefix of three or more characters. Names are labels; the id is the identity, and `hive rename` changes only the label.

## Naming notes

The project is **honeybee**, its CLI is **hive**, and interactive workers are **bees**. The `ap` binary name remains as a compatibility alias for the same CLI, and `hive v2 …` is the same CLI.

## State model documents

- [`adr/001-bee-runtime-turn-state-model.md`](./adr/001-bee-runtime-turn-state-model.md) — accepted domain semantics for Bee/Runtime/Turn/request/review state
- [`adr/002-event-journal-daemon-authority.md`](./adr/002-event-journal-daemon-authority.md) — event journal / daemon authority; experimental, not accepted
- [`STATE_MODEL_MIGRATION_SPEC.md`](./STATE_MODEL_MIGRATION_SPEC.md) — full storage cutover plan; deferred, not the implementation plan
- [`STATE_MODEL_V2_ASSESSMENT.md`](./STATE_MODEL_V2_ASSESSMENT.md) — takeover assessment, forward-only plan, and decision record
- [`design/`](./design/) — current contracts for the action queue, Cell retention, handoffs, mailbox-only bees, and more
