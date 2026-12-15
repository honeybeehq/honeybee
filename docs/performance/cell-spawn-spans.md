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
