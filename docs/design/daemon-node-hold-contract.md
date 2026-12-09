# Daemon Node-pin startup gate: hold vs. transient failure

Before it opens the store or socket, `hive v2 daemon run` (`runDaemon`, `v2/daemon/src/main.ts`)
checks the recorded native Node pin (`node-runtime.json`) and the interpreter that is
running. The check (`checkDaemonNode`, `v2/core/src/nodeRuntime.ts`) runs
`HIVE_NODE_PATH --eval …` to read the binary's identity.

## Incident

On 2026-11-25, netcup-2's daemon was OOM-killed and systemd restarted it. Under memory pressure
the restarted daemon's identity probe failed. The old code dropped the subprocess error and
wrote a generic hold ("identity probe failed; a native Node executable is required"). `runDaemon`
then returned `0`. Under `Restart=on-failure`, a `0` exit counts as success, so systemd left the
node down for 14 days. A manual start on 2026-12-09 passed at once with the same binary
(same SHA-256).

## Classification (closed)

A failed check is either `transient` or `permanent` (`NodeCheckClassification`).

- **transient**: the host could not run the probe at that moment.
  - The probe subprocess or an fs call failed with `ETIMEDOUT`, `ENOMEM`, `EAGAIN`/`EWOULDBLOCK`,
    `EINTR`, `EMFILE`, `ENFILE`, `EBUSY` or `ETXTBSY`.
  - The probe was ended by an external or resource-abort signal: `SIGKILL`, `SIGTERM`, `SIGINT`,
    `SIGHUP`, `SIGQUIT`, `SIGABRT`, `SIGTRAP` or `SIGXCPU`. These cover the OOM killer, the probe
    timeout and a V8 allocation abort.
  - Its stderr reports memory or thread exhaustion.
- **permanent**: everything else. Examples: a missing or non-executable path, `ENOEXEC`, a
  deterministic non-zero exit (such as a loader or ABI failure with exit 126 or 127), a fault
  signal (`SIGSEGV`, `SIGILL`, `SIGBUS`), unparseable output, Electron, a wrong `execPath`,
  version or sha256 drift, a corrupt pin record, or a running interpreter that differs from the
  pin.

Every failure keeps its evidence (`NodeCheckFailure`): errno `code`/`errno`/`syscall`,
`exitStatus`, `signal`, `timedOut`/`timeoutMs`, and stdout/stderr, each clipped to 512
characters. The same evidence appears in the log line, the error message and the persisted
record.

## Exit contract

| Outcome | Persisted record | Exit | systemd (`Restart=on-failure`) | launchd (`KeepAlive.SuccessfulExit=false`) |
|---|---|---|---|---|
| ready | clears both records | daemon runs | — | — |
| transient, retries exhausted | `node-runtime-probe-failure.json` (`state: exited`) | `75` (EX_TEMPFAIL) | restarts | restarts |
| permanent hold | `node-runtime-held.json` (`state: held`) | `78` under a current unit, otherwise `0` | `failed (78/CONFIG)`, not restarted | stays down |

- **Transient:** the daemon retries in-process after 1, 3, 6 and 10 seconds (five attempts). It
  writes `retrying` and then `exited` records, but never a hold. If every attempt fails it exits
  `75`, and the service manager restarts it. Each failed start lasts at least 20 seconds, which
  is longer than systemd's default start-limit window (5 starts in 10 seconds). The restart loop
  therefore never reaches `start-limit-hit`, and it recovers once memory pressure subsides. A
  transient result never writes or removes a hold, because it proves nothing about the pin.
- **Permanent:** repeating the check cannot fix the pin, so restarting would only spin. The hold
  file is the machine-readable cause. Its fields are `state`, `reason: node_pin_invalid`,
  `detail`, `failure` and `at`.
  - Freshly rendered systemd units pair `RestartPreventExitStatus=78` with
    `Environment=HIVE_V2_HELD_EXIT_STATUS=78`. The daemon exits `78` only when that variable is
    present, so systemd reports the unit as `failed` instead of as a clean exit.
  - A launchd job, a legacy unit rendered before this change, and a foreground run do not set
    the variable. They get `0`, because a clean exit is the only status those managers do not
    restart. A non-zero exit there would make a restart loop every 2–10 seconds.
  - After the operator repairs the pin, the next start clears the hold.
- **Runtime-handover rollback:** the runtime launcher counts boot attempts whatever the exit
  status. A transient failure during `runtime.activate` therefore counts toward the
  three-attempt rollback, which is safe because the previous runtime uses the same pin.

## Diagnostics

`hive daemon status [--json]` reads both records when the daemon is unreachable:

- `repair`: the hold, with its preserved `detail`.
- `nodeProbeFailure`: the last transient failure, its attempt count, and whether the daemon is
  still retrying or has exited for a restart.

`hive daemon start` and `hive daemon restart` refuse only a permanent hold. A transient failure
is left for the daemon to retry. The daemon log carries the failure on `hived Node probe …` and
`hived held …` lines.
