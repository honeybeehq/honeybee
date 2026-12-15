# Cell spawn spans

Every Cell provisioning records one per-phase timing span in the daemon's
`telemetry.sqlite3` (table `cell_spawns`). The core store is not touched.

```sh
hive cell spawn-times              # median and p90 per phase on this machine
hive cell spawn-times --since 7d --json
```

Apiary reads spans through the `cell.spawnTimes` RPC verb (capability
`cell.spawn_times.v1`) and sends anonymous daily rollups.

## Phases

The top-level phases are consecutive intervals between clock marks, so they
add up: `spawnCall + queueWait + provision + envHooks + agentBoot = ready`,
and `ready + firstOutput = total`.

| Phase | From → to |
| --- | --- |
| `spawnCall` | spawn RPC received → spawn command enqueued (account admission, `cellPlan`, store writes) |
| `cellPlan` | inside `spawnCall`: resolve the base sha, check objects, reserve the Cell |
| `queueWait` | command enqueued → driver start |
| `provision` | driver start → the provisioning worker's result back on the daemon |
| `envHooks` | provisioned → runner launched (env-file restore, sandbox wrap, spawn spec) |
| `agentBoot` | runner launched → harness booted |
| `firstOutput` | booted → first agent output |

`provision` splits into `poolClaim`, `gitImage` (lookup/refresh), `packCopy`,
`hygiene`, `checkout`, `warm`, `restore` and `provisionOther` (the remainder:
worker start, ledger writes, the message hop).

First agent output is provider-served progress (`turn_progress`), a real
completed turn, the adapter's `agentOutput` line predicate (Codex), or a
chunk-minted `turn_started` (Grok, Kimi). A spawn without a prompt, or one
whose output arrives more than 10 minutes after boot, settles as `ready`.

Each span carries the pool hit, copy mode (`image-cow`/`cow` = copy-on-write,
`clone` = cold), git-image outcome (`hit`/`miss`/`refresh`/`off`), tracked
file count and bucket, harness and hashed repo key.

## Cost on the spawn path

Collection is clock reads (`performance.timeOrigin + performance.now()`)
and in-memory Map writes. The tracked-file count is read from the git index
header by the provisioning worker after it has posted its result. The span is
written after first output (or exit), in a deferred `setImmediate`, to the
separate telemetry database.

### Measured overhead (2026-12-15)

`scripts/perf/run.mjs --suite cell-spawn --cache warm --width 1`, interleaved
B/A/A/B then A/B/B/A runs of main (8a46aac9, B) against the spans commit (A).
The numbers are pooled means of the per-run means:

| Host | Runs × samples | accept | ready | usable |
| --- | --- | --- | --- | --- |
| metal-3 (ext4, sandbox on) | 4×15 + 4×30 | 101.8 vs 101.5 ms (+0.3%) | 414.8 vs 410.2 ms (+1.1%) | 431.0 vs 427.1 ms (+0.9%) |
| mini03 (APFS, sandbox off) | 8×30 | 90.6 vs 90.6 ms (−0.1%) | 290.0 vs 288.3 ms (+0.6%) | 307.6 vs 305.7 ms (+0.6%) |

Every delta is well inside the spread between runs of the same build:
30–40 ms on metal-3 and 15–17 ms on mini03. Adjacent A/B pairs on metal-3
differ by at most 4 ms. There is no measurable slowdown.

## Warm pool and git images (2026-12-15)

Cell ledgers showed warm-pool claims only on metal-1, the one node labelled
`nodeKind: satellite`. A node without `nodeKind` is a workstation, and the
pool defaulted to off there. `cells.warmPoolFree` now defaults to 1 on every
node kind, with two guards:

- **Disk headroom.** The pool tops up only while the Cells volume is above the
  start floor and at or above Cell retention's free-space target (floor plus
  hysteresis band, from `cells.retention.minFreePercent`/`minFreeBytes`). The
  daemon reads this from the start floor's cached sample, so there is no extra
  `statfs`. It logs `cell.warmpool.paused reason=disk` and `cell.warmpool.room`
  on each change.
- **Git images only where they reflink.** Workstations built a git image on
  the provisioning path even on ext4, where every placement then failed its
  copy-on-write probe and fell back to a clone. Images are now used only when a
  one-time reflink probe in the images root succeeds. The probe runs just after
  the Cell service starts, so it never lands on a spawn.

Set `cells.warmPoolFree: 0` to turn the pool off on a node.
