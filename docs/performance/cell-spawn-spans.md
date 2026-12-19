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

## Warm-pool claims that refetched the whole history (2026-12-18)

On the Studio, 45 of 50 spawns over a day were pool claims, yet `poolClaim`
took 5649 ms median and 7606 ms p90. A cold copy-on-write provision took
1598 ms.

The pool tops up right after a spawn, at that moment's Cell base. The next
spawn usually wants a newer commit, so the claim fetched it from the origin.
Members placed from a git image (`image-cow`) have no refs, so `git fetch`
offered no `have` lines and the origin sent the full history: about 550 MB and
15 s for one commit on the apiary origin. `clone` members on ext4 keep
`refs/remotes/origin/*`, so metal-2 never paid this.

The fix:

- The claim fetch passes `--negotiation-tip=<member sha>`. The same one-commit
  fetch takes 0.1 s.
- The top-up worker advances a stale member in place instead of discarding it.
  It renames the member out of the claimable set, fetches, checks out, settles
  the index and renames it back.
- With the pool on, the refresh timer (every 2 minutes, origins used in the
  last 24 hours) also runs without `fetchUpstream`. Without an upstream policy
  it only advances existing members and never builds new ones.

Scratch daemons from `v2/daemon/tests/helpers.ts`, stub harness,
`warmPoolFree: 1`, origin = a local clone of digitech-next (12,173 files on the
Studio, 9,673 on metal-2). Each round commits three files to the origin, waits,
spawns, waits for ready and stops. 16 rounds per run, all pool hits. Values are
median/p90 ms.

| Host | Build | Wait | poolClaim | provision | agentBoot | ready − spawnCall |
| --- | --- | --- | --- | --- | --- | --- |
| Studio (APFS) | before | 125 s | 3880/7361 | 3930/7445 | 110/112 | 4038/7563 |
| Studio (APFS) | after | 125 s | 95/129 | 140/193 | 110/113 | 255/305 |
| Studio (APFS) | after | 15 s | 231/694 | 275/1376 | 112/177 | 391/1595 |
| metal-2 (ext4) | before | 125 s | 330/354 | 447/473 | 132/140 | 584/621 |
| metal-2 (ext4) | after | 125 s | 196/227 | 303/328 | 132/141 | 441/471 |
| metal-2 (ext4) | before | 15 s | 349/406 | 465/584 | 128/156 | 604/1466 |
| metal-2 (ext4) | after | 15 s | 333/353 | 443/1869 | 133/141 | 587/2012 |

A 125 s wait lets one refresh tick advance the member, so the claim is
exact. A 15 s wait claims a member one commit behind. `ready` is reported
without `spawnCall` because the test daemon's spawn call grows about 130 ms per
spawn in both builds. The 15 s p90s carry 1–2 s `provisionOther` spikes that
recur at 60 s marks in both builds and are not caused by the pool.

The `agentBoot` rise in production, from 366 to 1321 ms median, comes from the
harness mix rather than the pool. Per harness, the medians barely moved:
agy 1314 → 1478, codex 292 → 370, claude 57 → 61 ms. A scheduled agy bee made
69% of the pool claims, and agy boots in about 1.3 s however the Cell was
provisioned. The stub's `agentBoot` is the same in both builds.

## Warm-pool claims slower than a cold Cell on metal-2 (2026-12-19)

After the fix above, metal-2 pool claims for digitech-next (about 14,100
files) still took 4826, 5313 and 5472 ms. A cold clone provision of the same
tree takes about 1.5 s.

Apiary pins every Cell to its Product's integrated tip
(`refs/apiary/home-main`). On metal-2 that tip was 698 commits and 4,646 files
ahead of the origin's `origin/main`, which nothing fetches there. The pool
kept its members at the Cell base, `origin/main`, so every claim was a delta
across that whole gap. The member was cloned before Apiary added the newest
commit to the origin, so the claim had to fetch. `--negotiation-tip` offers
only the member's HEAD, which is the stale base, so the origin re-sent every
object since then: 4.8 s and 28 MB for a single new commit, then a 4,646-file
checkout. The scratch benchmark above did not catch this because its spawns
were unpinned and so always wanted the base.

The fix: the pool now parks members at the sha the origin's latest fresh
spawn provisioned, when that sha has commits the Cell base lacks
(`poolTargetSha`). A claim then fetches and checks out only what landed since
the previous spawn. An older pin (an ancestor of the base) and an unpinned
spawn still follow the base. Revives and restores re-provision old shas, so
they do not move the target. A restarted daemon seeds the target from each
origin's newest Cell row, so an activation does not move members back to the
stale base.

Scratch daemons from `v2/daemon/tests/helpers.ts`, stub harness,
`warmPoolFree: 1`, metal-2 ext4. The origin is a local clone of digitech-next
with `origin/main` at 8ec5beec and `refs/apiary/home-main` at 4459839e (14,152
files at the spawned commits). Each round adds a 3-file commit, waits 20 s,
spawns, waits for first output and stops. In the pinned run each new commit
lands on `refs/apiary/home-main` and the spawn passes its sha, as Apiary does.
In the unpinned run commits land on the origin's `main` and the spawn passes
no sha. There are 16 rounds after one cold warm-up spawn. Values are
median/p90 ms. `ready − spawnCall` leaves out the test daemon's growing spawn
call, as above.

| Spawns | Build | Pool hits | poolClaim | provision | ready − spawnCall |
| --- | --- | --- | --- | --- | --- |
| pinned | before | 15/16 | 5461/5612 | 5594/5791 | 5743/5946 |
| pinned | after | 16/16 | 432/457 | 559/592 | 708/756 |
| unpinned | before | 16/16 | 404/559 | 532/702 | 689/872 |
| unpinned | after | 16/16 | 405/553 | 534/698 | 696/853 |

The same bench on the Studio (APFS). The origin there has no
`refs/apiary/home-main`, so the pin is `origin/main` (14,215 files) and the
stale base is `origin/main~300`. Its scratch members were `clone` mode.

| Spawns | Build | Pool hits | poolClaim | provision | ready − spawnCall |
| --- | --- | --- | --- | --- | --- |
| pinned | before | 16/16 | 983/1024 | 1028/1067 | 1131/1150 |
| pinned | after | 16/16 | 286/295 | 326/335 | 403/443 |
| unpinned | before | 16/16 | 273/282 | 312/324 | 418/439 |
| unpinned | after | 16/16 | 274/286 | 316/328 | 393/429 |

The before run's one miss was a cold provision (1265 ms) while the member was
still being rebuilt. A cold clone provision of this tree takes 1.3 to 1.5 s,
so before the fix the pool was about four times slower than having no pool.
