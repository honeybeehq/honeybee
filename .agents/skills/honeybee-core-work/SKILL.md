---
name: honeybee-core-work
description: Apply the mandatory Honeybee v2 core architecture contract. Use for every task in the Honeybee repository, especially work involving the store, daemon, RPC/CLI, mailbox, urgency, commands, runtime drivers, harness adapters, lifecycle, generations, recovery, Cells, tmux, accounts, deployment, or Apiary integration.
---

# Honeybee Core Work

Read this before planning or editing. Preserve these boundaries unless the operator makes
a new architecture decision and the governing spec/tests change with the code.

## Authority and storage

- Use one SQLite authority and serialized daemon/core writer per node.
- Route mutations through versioned daemon RPC; keep the CLI thin.
- Permit read-only fallback only without the daemon and label it stale.
- Keep session logs as append-only harness evidence, not lifecycle truth.
- Publish snapshots plus seq-numbered deltas; require a snapshot after any gap.
- Keep audit rows append-only and semantic no-ops quiet/idempotent.
- Keep closed vocabularies closed; an unmatched condition is a software bug.

## Durable state model

Lifecycle is `active <-> archived -> deleted`.

- `stop` ends a runtime and preserves the active bee.
- `archive` files the bee; human, operator and peer mail auto-unarchives it. Automated
  mail (`senderKind: automation`, `automationKind`, `auth.resume`/`quota.resume`) and
  system revives (`after_stop`, `quota_recovery`, auth-death) queue but never unarchive.
- `delete` immediately removes the bee and owned durable data.
- A message is accepted whenever lifecycle is not `deleted`.

Runtime is `booting -> running <-> idle -> stopped`, with `booting -> stopped` legal.

- Nothing leaves `stopped`; revive creates generation N+1.
- Exit causes: `clean`, `crashed`, `stopped_by_user`, `stopped_by_system`,
  `machine_restart`.
- After a restart, re-adopt surviving runtimes by exact process identity. Runtimes with
  no matching live process may reconcile to `stopped(machine_restart)` without failure.
- Fence runtime commands by generation; stale intent audits and settles as a no-op.

Condition flags are only `auth_needed`, `resource_blocked`, `spawn_failed`, and
`node_unreachable`.

Flags describe explicit boundaries, never substitute for runtime state.

## BeeView contract

Derive, never persist as competing truth:

- `reachable`: lifecycle is not deleted; `working`: runtime is booting/running.
- `waitingForYou`/`blocked`: current explicit turn, output, request, or flag facts.
- `lastOutputAt`: raw evidence for consumer read cursors.

A stopped bee remains reachable. Never require “revive” or expose `crashed` as user state.
Silence and time passage never prove idle, completion, crash, or unreachability.

## Mailbox and delivery

- Make `send` a transactional mailbox insert, independent of process health.
- Enqueue wake intent in the same transaction when no usable runtime exists.
- Keep per-bee FIFO among eligible messages.
- Preserve undelivered mail across runtime/daemon crashes.
- Record the consuming generation and never silently lose or logically double-deliver mail.

- `now`: interrupt, then deliver; `next`: next accept point/default; `idle`: runtime idle.

The optional human-first policy is an explicit eligibility exception: authenticated
Apiary human next/idle chat waits for a genuine turn end, precedes ordinary pending
background, and runs one human turn at a time. Background stays ineligible while
a human is pending or its turn is active. Human-human and background-background
FIFO and required system seed precedence remain intact. Explicit human now retains
interrupt semantics. SenderKind alone grants no provenance; policy off preserves
the ordinary urgency contract. Native self-wake admission races remain a strict
enablement gate; observed idle alone is not an atomic native fence.

The optional mail-batching policy is a second explicit exception. During the durable
active-human window (unique authenticated admission within 120 seconds, human-caused
turn still open, or an owner-provided unanswered-human fact), ordinary background is
held and its wake is deferred. Release creates one normal wake when needed and one
frozen FIFO digest group at a clean turn boundary. Group membership and the exact
written confirmation attempt survive restart; confirmation settles every member
atomically. Full original bodies remain available through typed paging. Frozen members
cannot be individually canceled, expedited, or resent. Trusted automation classifications
may bypass the window only at a clean boundary, after humans; peer urgency and body
text never grant bypass. Policy off retains the ordinary mailbox and wake contract.

Otherwise urgency controls eligibility, never FIFO order or whether a stopped bee wakes. Map buz
compatibility onto this mailbox. Allow `mail.cancel`/`mail.expedite` only before delivery.
Measure every accepted message with invariant-1 telemetry: deliver within the policy bound
or record a durable structured violation.

## Action queue (v24)

- One execution lane per bee; release the next action only after its predecessor
  `succeeded`. Failure, cancellation, a question or an uncertain outcome hold downstream.
- Delivery, turn end, idle, elapsed time and transcript text never complete an action:
  only an attempt-fenced `action.report` (bee + token) or an owner receipt
  (`cell.capture` report, archive command) does.
- Agent instructions are ordinary mail (`origin: action.dispatch`, default urgency `next`).
  Structured kinds stay with their owners; unavailable executors mean `waiting/executor`.
- Retry is a new attempt; reconcile is a result for the same attempt. A capture whose
  receipt was lost is probed through the Cell owner, never repeated blindly.
- Contract: `docs/design/action-queue-contract.md`.

## Commands and recovery

- Use `queued -> running -> done | failed`; replay interrupted commands as `queued` on boot.
- Claim/settle idempotently with finite backoff and typed failures.
- Preserve caller idempotency keys; duplicates return the original effect.
- Count pre-real-boot exits against one per-bee budget; synthetic readiness is not proof.
- Reset only on real output/operator revive; exhaust to `spawn_failed` and suppress churn.

## Daemon, adapters, and drivers

- Boot: replay store, snapshot exact live identities, reconcile/reap, sweep mail, resume loops.
- Adapters parse harness events; drivers own substrate/process effects; the daemon validates
  transitions and policy; the core persists and derives views.
- Treat assistant output on an idle self-woken runtime as a turn edge; deduplicate it.
- Never derive canonical state from tmux glyphs, pane silence, or transcript text.
- Keep Cell provisioning/maintenance/sampling off the RPC accept hot path.
- Signal only exact PID/PGID plus birth identity; bound/single-flight maintenance.

Detached runner hosts own HSR child stdio, including for Cell runtimes. Production daemon
shutdown detaches without signaling those hosts. Preserve surviving bees across deploys
and daemon restarts with the same process and runtime generation. The successor daemon
verifies the stored PID and birth identity, reconnects the host socket, and resumes the
generation's observation journal from the core's committed cursor. Keep lifecycle authority
in SQLite; runner status and journals supply evidence, not another state store.
A row missing its pid or birth may be adopted only from its own generation's runner status, and only when the host's pid and birth match a live process. Never end an older generation's runner unless its host or agent pid and birth match a live process, and never during a handover, move, handoff or open thread operation.

Missing or corrupt recovery evidence requires conservative degraded adoption; never
fabricate liveness or idle. Bee survival does not guarantee uninterrupted daemon RPC access.
For restart behavior, inspect `v2/driver-hsr/src/runner-host.ts`,
`v2/driver-hsr/src/driver.ts`, and `v2/daemon/src/daemon.ts`. Verify recovery with
`v2/driver-hsr/tests/runner-host.test.ts`.

## Deployment and compatibility

- Change the live runtime only through `runtime.install` and `runtime.activate` (versioned
  atomic `runtime/current`, census to `meta.handover`, service-manager restart issued by
  the old daemon, `boot.handover` on the successor); the launcher at `runtime/launch`
  reverts a candidate that fails to boot three times. Never deploy from or symlink to a
  mutable working tree.
- Keep removed internals removed: no swarms, colonies, old buz store, `kill`, `retire`,
  state-file authority, or multi-path daemon control.
- Keep compatibility aliases only at documented CLI edges mapping to v2 primitives.

## Working rules

1. Inspect `git status`; preserve concurrent work.
2. Update schema, types, mirror, RPC, CLI, migrations, and tests coherently.
3. Test crashes, restarts, fencing, replay, urgency, duplicate keys, and budgets.
4. Use deterministic clocks and assert bounded outcomes, not one race ordering.
5. Run targeted/applicable gates and real smokes; deploy only when honestly green.

For architecture changes, consult the Apiary reset specs and current v2 source.
