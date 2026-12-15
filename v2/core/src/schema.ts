/**
 * DDL for the one-SQLite-database-per-node core store (spec 01 schema draft).
 * Session logs / runtime event streams stay as append-only files OUTSIDE the DB;
 * only their path is recorded on the bee.
 */

/**
 * Stamped into meta('schema_version') on open. Bump when the schema changes
 * shape. An OLDER (or pre-stamp v1) store is migrated by explicit code in the
 * store constructor — never silently. Open refuses a store whose
 * meta('min_reader_schema') is above this build's SCHEMA_VERSION (typed
 * SchemaVersionError); a newer store at or below it opens read-write and keeps
 * its stamp. MIN_READER_SCHEMA stays put for an expand step (nullable columns,
 * new tables) and is set to the new SCHEMA_VERSION by a contract step (a
 * dropped or rewritten column or table, a widened CHECK, a new value in a
 * closed vocabulary).
 *
 * History:
 *   v1 — WP1..WP6a shape (unstamped; stores without the meta key are v1).
 *   v2 — spec 06 §4.2 one-key idempotency: adds the nullable UNIQUE
 *        `commands.idempotency_key` column and the `rpc_idempotency` results
 *        table (additive; migration = ALTER TABLE ADD COLUMN).
 *   v3 — WP7 continuity (spec 07 §F): adds `bees.provider_session_id` (the
 *        harness-native session/thread id revive resumes with),
 *        `bees.env` (per-bee env overrides, e.g. the harness config home an
 *        imported bee's session lives in) and `bees.imported_from`
 *        (provenance: null | "frozen"). Additive; migration = ALTER TABLE
 *        ADD COLUMN ×3.
 *   v4 — spawn-failure budget (contract §4.2 `spawn_failed`, spec 01 B5):
 *        adds `bees.spawn_failures`, the count of consecutive runtimes that
 *        exited during `booting`. One budget per bee across wake-driven
 *        revives; exhaustion sets `spawn_failed` and suppresses further
 *        wakes. Additive; migration = ALTER TABLE ADD COLUMN.
 *   v5 — per-bee spawn args: adds `bees.args` (nullable json array of
 *        harness CLI args layered over the agent spec at spawn; the frozen
 *        importer fills it from the old record's launch argv so a resumed
 *        old-world bee keeps its model/effort/permission flags). Additive;
 *        migration = ALTER TABLE ADD COLUMN ×1.
 *   v6 — pre-flip verb set (parenting, fork, questions, seals): adds
 *        `bees.parent_id` (nullable soft ref to the spawning bee),
 *        `bees.forked_from` (provenance: the bee this one was forked from)
 *        and `bees.fork_seed` (the source's provider session id the FIRST
 *        runtime forks from; consumed when the fork reports its own id),
 *        plus the `questions` and `seals` tables. Additive; migration =
 *        ALTER TABLE ADD COLUMN ×3 + CREATE TABLE IF NOT EXISTS ×2.
 *   v7 — accounts and auth (spec 08 CORE): adds the `accounts` table (a
 *        provider login identity: harness + home + label + status + penalty),
 *        `account_limits` (the latest limits snapshot per account, feeding
 *        the calibrated selector), `selection_cursors` (durable selector
 *        cursors — rows, not a json file) and `bees.account`
 *        (declared intent, concrete after spawn — never 'auto'). Additive;
 *        migration = ALTER TABLE ADD COLUMN ×1 + CREATE TABLE IF NOT EXISTS ×3.
 *   v8 — delivery urgency (spec 01 Q2 amendment 2026-08-18): adds
 *        `mailbox.urgency` ('now'|'next'|'idle', default 'next') — the meaning
 *        the reserved `priority` column was holding a seat for. `priority`
 *        stays for compat but is documentation-only; urgency is the semantics
 *        (eligibility, never FIFO reordering). Additive; migration =
 *        ALTER TABLE ADD COLUMN ×1.
 *   v9 — synthetic-boot budget (the 2026-08-18 soak finding): adds
 *        `runtimes.boot_evidence` ('synthetic'|'real', NULL while booting) —
 *        HOW the runtime left `booting`. A readyAtSpawn harness (claude
 *        stream-json) gets a driver-minted synthetic `booted` at spawn; that
 *        must not reset the bee's spawn-failure budget, and a crashed/clean
 *        exit from a synthetic-running generation counts against the budget
 *        exactly like an exit during `booting`. Only REAL evidence (a signal
 *        the adapter parsed from actual process output) marks 'real' and
 *        resets the budget. Additive; migration = ALTER TABLE ADD COLUMN ×1;
 *        existing live rows migrate as NULL, which counts as real for exit
 *        accounting (never punish a pre-migration runtime).
 *  v10 — pretty handles (operator ruling 2026-08-19): adds `bees.handle` —
 *        a short human display id (`CL.a3f2`: harness prefix + hex), minted
 *        by the owning node at spawn. UNIQUE per node (partial index; the
 *        daemon is the sole writer, so minting is a local check + retry —
 *        no distributed coordination). The UUID stays the one canonical id
 *        in tables/RPC; handles are the human tier of the resolution ladder
 *        (exact id → exact handle → exact name → unique prefix). Additive;
 *        migration = ALTER TABLE ADD COLUMN ×1 + backfill mint for existing
 *        rows (an imported bee whose old id already looks like a handle
 *        keeps it as its handle).
 *  v11 — agent task lists (brought back from v1 `hive task`): `tasks` (one
 *        row per micro-task; bee lists cascade with the bee; shared lists
 *        have bee_id NULL) and `task_supply` (per-bee auto-supply config +
 *        breaker). Delivery stays the mailbox — feeding a task is one idle
 *        send. Additive; migration = CREATE TABLE IF NOT EXISTS ×2.
 *  v12 — typed account-limit failures: adds
 *        `account_limits.unreadable_reason`, a closed classification that
 *        lets clients distinguish unsupported providers, expired/failed
 *        authentication, provider errors, and timeouts without parsing prose.
 *        Additive; migration = ALTER TABLE ADD COLUMN ×1.
 *  v13 — provider-authored display windows: adds
 *        `account_limits.display_windows` as a JSON array. Standard 5h/weekly
 *        fields remain the routing contract; display windows preserve named
 *        multi-pool plans such as Cursor Models vs Other Models.
 *        Additive; migration = ALTER TABLE ADD COLUMN ×1.
 *  v14 — durable automatic-naming usage: adds the append-only `naming_usage`
 *        telemetry table. It records one row per generator attempt, including
 *        direct-API token counts, the price rates used at request time,
 *        estimated cost, latency, and provider request ids. It is operational
 *        telemetry (like rpc_idempotency), not replayable Hive state.
 *  v15 — crash-safe runner observation recovery: adds
 *        `runtime_observation_cursors`, one generation-fenced applied byte
 *        cursor into the runner host's output-only observation journal. The
 *        daemon advances it only after every normalized effect through that
 *        cursor has committed; restart replay is therefore deterministic and
 *        at-least-once without crossing runtime generations.
 *  v16 — account login flows (tmux-independent login, 2026-08-28): adds
 *        `login_flows`, the durable, mirrored record of one account's
 *        sign-in (methods, phase, authorization URL / device code, requested
 *        input descriptors, typed error, revision). Carries no secret and no
 *        raw worker output. Additive; migration = CREATE TABLE IF NOT EXISTS.
 *  v17 — provider-declared flag expiry: adds `flags.resets_at` and backfills
 *        parseable reset instants from existing resource-blocked details.
 *  v18 — bounded mailbox history: adds `mail_history_enqueues`, its projection
 *        cursor, and partial audit indexes for bounded lifecycle/deletion
 *        folding. Additive; migration creates and backfills the projection.
 *  v19 — `refresh_deferred` limits class: widens the
 *        `account_limits.unreadable_reason` CHECK so a refresh stood down to
 *        a live runtime (which owns the rotating OAuth chain, HIVE-2) is
 *        typed distinctly from a real auth failure. SQLite cannot alter a
 *        CHECK, so the migration rebuilds the table and carries rows across.
 *  v20 — earned Codex reset credits: adds the nullable
 *        `account_limits.rate_limit_reset_credits` JSON snapshot.
 *  v21 — bounded external-parent lineage: adds `bees.parent_external`, a
 *        required boolean flag that distinguishes a globally unique parent
 *        owned outside this node from the existing local soft reference.
 *        Existing rows default to local lineage (`0`).
 *  v22 — Cell→checkout move: `bees.placement_version`, `bees.active_move_id`,
 *        `bees.cell_id`, plus `cells`, `bee_moves`, and `cell_ops` tables.
 *  v23 — durable session handoff: `bees.active_handoff_id`, the
 *        `bee_handoffs` receipt table, the `transcript_segments` table (one
 *        row per harness/provider-thread run of a bee's session log; segment
 *        0 is backfilled for every existing bee from its agent + session log
 *        path), and the `mail_history_enqueues.origin` CHECK widened with
 *        `handoff.seed` (table rebuild, rows carried across).
 *  v24 — durable per-bee action queue: the `actions` table (one queued
 *        instance per accepted action: definition snapshot, inputs, ordering,
 *        attempt + dispatch + result state), `action_queues` (per-bee pause
 *        flag + append cursor), `action_enqueues` (idempotency receipts of
 *        accepted enqueue requests), and the `mail_history_enqueues.origin`
 *        CHECK widened with `action.dispatch` (table rebuild, rows carried
 *        across). Additive; migration = CREATE TABLE IF NOT EXISTS.
 *  v25 — thread fork/handoff operation receipts, pinned source prefixes, and
 *        durable copy/compaction/start readiness. Additive table and indexes.
 */
/** v26 widens commands with reconnect_tools; v27 adds the opt-in credential authority table.
 * v27 refuses older binaries even when no account is enrolled. Roll back behavior with
 * credentials.disable; binary downgrade requires a separately planned store restore.
 * v28 adds durable, generation-reconciled automatic-account start reservations
 * and shared-owner claim confirmation.
 * v29 was briefly used by reverted action-reminder build 7374447d; refuse those stores.
 * v30 adds permanent fleet-enrolled human references and reservations. It must exceed
 * that historical writer's maximum version so it cannot bypass the new reservations.
 * Older writers cannot maintain reference reservations: rollback requires a store restore.
 * v31 — Cell retention: the `cells.state` CHECK gains `evicted` and the row gains
 * `evicted_at` + `evicted_head` (table rebuild, rows carried across by name).
 * v32 — `accounts.weekly_ceiling`: nullable operator ceiling (1..100) on weekly used%.
 * v33 — `auth_interruptions`: one row per turn cut off by an authentication failure, with
 * the continuation it earned; the `mail_history_enqueues.origin` CHECK gains `auth.resume`
 * (table rebuild, rows carried across).
 * v34 — `accounts.paused_by` / `paused_owner` / `paused_at`: who holds a pause
 *        (operator | quota | lease + external owner id). Additive; migration =
 *        ALTER TABLE ADD COLUMN ×3 (existing paused rows backfill as operator).
 * v35 — a dying login is visible: `accounts.status_reason` + `accounts.refresh_token_expires_at`;
 * the credential authority gains the terminal `login_required` phase, `refresh_token_expires_at`
 * and the secret-free last refresh `failure` (table rebuild, rows carried across by name).
 * v54 — H5 Champions: `champions` (identity, home, template binding, current incarnation) and
 * `champion_home_objects` (home bundles in the object store); additive CREATE TABLE IF NOT EXISTS.
 * v55 — H6a bee durability: `bee_resume_bundles` (encrypted harness-state bundles in the object store)
 * and `bee_epochs` (import fence); additive CREATE TABLE IF NOT EXISTS.
 * v56 — H6 account authority: `accounts.share_id` and `accounts.share_epoch` (the credential share
 * and its authority epoch, owned by Honeybee); additive; migration = ALTER TABLE ADD COLUMN ×2.
 * v57 — H7 gateways and skills: `gateways` (the MCP endpoints Apiary registers; Honeybee writes
 * `<storeRoot>/gateways/<name>.json` from these rows) and `skill_tree` (the one content-hashed skill
 * tree installed into every Honeybee-owned home); additive CREATE TABLE IF NOT EXISTS ×2.
 * v58 — H5 Champion bee kind: `bees.kind` (`agent` | `champion`; a Champion incarnation is born
 * `champion` by champion.start); additive; migration = ALTER TABLE ADD COLUMN.
 * v59 — D1 reader gate: meta('min_reader_schema'); no table changes; contract, since no earlier
 * build reads the key.
 * v60 — `bees.last_message`: bounded plain-text excerpt of the last assistant message, written in
 * the turn-end transaction; additive; migration = ALTER TABLE ADD COLUMN.
 * v61 — Cell work bundles: `cells.work_bundle_at` / `work_bundle_sha` / `work_bundle_bytes` (the local
 * bundle saved at eviction) and `cells.hold_reason` / `hold_detail` (why retention holds the Cell);
 * additive; migration = ALTER TABLE ADD COLUMN ×5.
 * v62 — `flags.error`: the typed refusal behind a `spawn_failed` (JSON, the login flow's error shape with
 * its CLI facts); additive; migration = ALTER TABLE ADD COLUMN.
 * v63 — per-bee running token totals: `bees.token_totals` (JSON tokens/turns/lastModel; NULL = unknown)
 * and `transcript_segment_cursors.token_tally` (the tally state the next cut continues from), both
 * written in the segment-cut transaction; additive; migration = ALTER TABLE ADD COLUMN ×2.
 * v64 — `runtimes.harness_version`: the harness version a runtime's session started on (agy reports it);
 * additive; migration = ALTER TABLE ADD COLUMN. 48aea010 added it at v63, so v63 stores lacked it.
 * v65 — `bee_handoffs.wake` and `bee_handoffs.seed`: lazy (`on_mail`) and seedless (`none`) handoffs;
 * additive; migration = ALTER TABLE ADD COLUMN ×2.
 * v66 — `claude.connectors.v1`: `accounts.claude_ai_connectors` (operator scope; NULL = the default),
 * `runtimes.claude_ai_connectors` (the decision a generation launched with) and the
 * `bee_claude_connector_grants` table (kernel attestations, never copied with a bee row), the
 * `bee_claude_connector_staged_grants` table (a handoff's attestation, installed at its switch) and the
 * `account_login_identities` table (the login identity verified for one credential revision);
 * additive; migration = ALTER TABLE ADD COLUMN ×2 + CREATE TABLE ×3. */
export const SCHEMA_VERSION = 66;
export const MIN_READER_SCHEMA = 59;

export const QUESTIONS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS questions (
  id                  TEXT PRIMARY KEY,
  bee_id              TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
  generation          INTEGER,
  text                TEXT NOT NULL,
  options             TEXT,
  status              TEXT NOT NULL CHECK (status IN ('open','answered','withdrawn','dismissed')),
  answer              TEXT,
  asked_at            INTEGER NOT NULL,
  answered_at         INTEGER,
  answered_by         TEXT,
  delivery_message_id INTEGER,
  withdrawal_reason   TEXT,
  withdrawn_at        INTEGER,
  dismissed_at        INTEGER,
  dismissed_by        TEXT,
  dismissal_message_id INTEGER,
  CHECK ((status = 'dismissed') = (dismissed_at IS NOT NULL)),
  CHECK ((status = 'dismissed') = (dismissed_by IS NOT NULL)),
  CHECK (dismissed_by IS NULL OR dismissed_by = 'rpc'),
  CHECK (status <> 'dismissed' OR (answer IS NULL AND answered_at IS NULL AND answered_by IS NULL AND delivery_message_id IS NULL AND withdrawal_reason IS NULL AND withdrawn_at IS NULL)),
  CHECK (status = 'dismissed' OR dismissal_message_id IS NULL),
  CHECK ((status = 'withdrawn') = (withdrawn_at IS NOT NULL)),
  CHECK ((status = 'withdrawn') = (withdrawal_reason IS NOT NULL)),
  CHECK (status <> 'withdrawn' OR (answer IS NULL AND answered_at IS NULL AND answered_by IS NULL AND delivery_message_id IS NULL)),
  CHECK ((status = 'answered') = (answered_at IS NOT NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS questions_open ON questions(bee_id, asked_at) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS questions_delivery_message ON questions(delivery_message_id) WHERE delivery_message_id IS NOT NULL;
`;

export const AUTH_INTERRUPTIONS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS auth_interruptions (
  id                       INTEGER PRIMARY KEY AUTOINCREMENT,
  bee_id                   TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
  account                  TEXT NOT NULL,
  generation               INTEGER NOT NULL CHECK (generation >= 1),
  message_ids              TEXT NOT NULL DEFAULT '[]',
  turn_progress            TEXT NOT NULL CHECK (turn_progress IN ('none','some','unknown')),
  credential_revision      TEXT NOT NULL,
  detail                   TEXT NOT NULL,
  interrupted_at           INTEGER NOT NULL,
  state                    TEXT NOT NULL CHECK (state IN ('open','restored','resumed','completed','cancelled','superseded')),
  blocked_revision         TEXT,
  restored_revision        TEXT,
  restored_by              TEXT CHECK (restored_by IN ('login','capture','refresh','limits_probe','credentials_restored','account_swap')),
  restored_at              INTEGER,
  continuation_kind        TEXT CHECK (continuation_kind IN ('redeliver','continue','revive')),
  continuation_message_ids TEXT NOT NULL DEFAULT '[]',
  settled_at               INTEGER,
  settle_reason            TEXT CHECK (settle_reason IN ('stopped_by_user','archived','turn_succeeded','auth_failed_again','auth_recovery_expired','auth_recovery_cancelled')),
  death_recovery TEXT
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS auth_interruptions_live
  ON auth_interruptions(bee_id) WHERE state IN ('open','restored','resumed');
CREATE INDEX IF NOT EXISTS auth_interruptions_by_bee ON auth_interruptions(bee_id, id);
`;

export const ACCOUNT_CREDENTIAL_ATTENTION_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS account_credential_attention (
  account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  cause TEXT NOT NULL CHECK (cause IN ('live_chain_ambiguous','keychain_publication_failed')),
  intended_hash TEXT,
  intended_expires_at INTEGER,
  CHECK (cause != 'keychain_publication_failed' OR (intended_hash IS NOT NULL AND intended_expires_at IS NOT NULL))
) STRICT;
`;

export const ACCOUNT_CREDENTIAL_AUTHORITIES_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS account_credential_authorities (
  account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  phase TEXT NOT NULL CHECK (phase IN ('enrolling','ready','refreshing','uncertain','login_required','disabling','disabling_uncertain','disabled','handing_off','adopting')),
  generation INTEGER NOT NULL,
  expires_at INTEGER,
  operation_key TEXT,
  updated_at INTEGER NOT NULL,
  refresh_token_expires_at INTEGER,
  failure TEXT,
  authority_instance_id TEXT
) STRICT;
`;
export const ACCOUNT_CREDENTIAL_AUTHORITIES_V27_COLUMNS = ["account", "phase", "generation", "expires_at", "operation_key", "updated_at"] as const;

export const ACCOUNT_ADMISSIONS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS account_admission_reservations (
  id                         TEXT PRIMARY KEY,
  request_key                TEXT NOT NULL UNIQUE,
  scope                      TEXT NOT NULL,
  account                    TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  source_account             TEXT,
  operation                  TEXT NOT NULL CHECK (operation IN ('spawn','swap','fork','handoff')),
  units                      REAL NOT NULL CHECK (units > 0),
  bee_id                     TEXT,
  reconcile_after_generation INTEGER NOT NULL CHECK (reconcile_after_generation >= 0),
  receipt                    TEXT NOT NULL,
  created_at                 INTEGER NOT NULL,
  expires_at                 INTEGER NOT NULL,
  confirmed_at               INTEGER,
  released_at                INTEGER,
  CHECK (expires_at > created_at)
) STRICT;
CREATE INDEX IF NOT EXISTS account_admission_active
  ON account_admission_reservations(account, expires_at)
  WHERE released_at IS NULL;
`;

export const ACCOUNTS_NATIVE_INDEX_SQL = "CREATE UNIQUE INDEX IF NOT EXISTS accounts_native_harness ON accounts(harness) WHERE native = 1";

/**
 * Current shape shared between SCHEMA_SQL and the v19 table rebuild so a
 * migrated store and a fresh store cannot drift.
 */
export const ACCOUNT_LIMITS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS account_limits (
  account              TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  fetched_at           INTEGER NOT NULL,
  readable             INTEGER NOT NULL CHECK (readable IN (0,1)),
  unreadable_reason    TEXT CHECK (unreadable_reason IS NULL OR unreadable_reason IN ('unsupported','auth_expired','auth_failed','provider_error','timeout','refresh_deferred')),
  error                TEXT,
  plan                 TEXT,
  five_hour_pct        REAL,
  five_hour_resets_at  INTEGER,
  five_hour_minutes    INTEGER,
  weekly_pct           REAL,
  weekly_resets_at     INTEGER,
  weekly_minutes       INTEGER,
  fable_weekly_pct     REAL,
  fable_resets_at      INTEGER,
  fable_minutes        INTEGER,
  display_windows      TEXT NOT NULL DEFAULT '[]',
  rate_limit_reset_credits TEXT
) STRICT;
`;

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS account_limit_observations (
  account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  record TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS lease_material_proofs (
  account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  record TEXT NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

-- No bee foreign key: reservations survive deletion. Only the enrolled issuer
-- may allocate locally; the fleet registry owns collision-free namespace codes.
CREATE TABLE IF NOT EXISTS human_ref_registry (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  authority_id TEXT NOT NULL,
  public_key TEXT NOT NULL,
  private_key TEXT NOT NULL,
  next_value TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS human_ref_allocations (
  installation_id TEXT PRIMARY KEY,
  namespace TEXT NOT NULL UNIQUE,
  receipt TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS human_ref_issuer (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  namespace TEXT NOT NULL,
  installation_id TEXT NOT NULL,
  authority_id TEXT NOT NULL,
  receipt TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS bee_reference_claims (
  bee_id TEXT PRIMARY KEY,
  handle TEXT COLLATE NOCASE,
  human_ref TEXT UNIQUE COLLATE NOCASE,
  issuing_namespace TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS bee_handle_reservations (
  handle TEXT PRIMARY KEY COLLATE NOCASE
) STRICT;

CREATE TABLE IF NOT EXISTS bees (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  agent            TEXT NOT NULL,
  substrate        TEXT NOT NULL,
  cwd              TEXT NOT NULL,
  title            TEXT,
  tags             TEXT NOT NULL DEFAULT '[]',
  session_log_path TEXT,
  lifecycle        TEXT NOT NULL CHECK (lifecycle IN ('active','archived')),
  created_at       INTEGER NOT NULL,
  archived_at      INTEGER,
  last_output_at   INTEGER,
  -- v3: harness-native session/thread id of the bee's conversation (claude
  -- session_id, codex thread id). Recorded from the runtime's booted signal;
  -- revive hands it back to the harness (claude --resume / codex thread/resume)
  -- so a new generation continues the same conversation (spec 07 §F).
  provider_session_id TEXT,
  -- v3: per-bee env overrides applied over the agent spec at spawn (json
  -- object of strings). The importer uses it for the harness config home
  -- (CLAUDE_CONFIG_DIR / CODEX_HOME / …) an old-world session lives in.
  env              TEXT NOT NULL DEFAULT '{}',
  -- v3: provenance — null for bees born in v2, "frozen" for records imported
  -- from the frozen old-world store (id preserved; details in the audit row).
  imported_from    TEXT,
  -- v4: consecutive boot failures — runtimes that exited (crashed/clean)
  -- while still booting. Reset to 0 by a successful boot (booting →
  -- running) or an operator revive. The wake path applies the B5 backoff
  -- table to it and stops reviving at the budget (spawn_failed flag).
  spawn_failures   INTEGER NOT NULL DEFAULT 0,
  -- v5: per-bee harness CLI args (json array of strings, or NULL = none),
  -- composed over the agent spec's args at spawn (daemon resolveSpawnSpec:
  -- spec args < spec defaultArgs < bee args < resume args; later wins per flag).
  args             TEXT,
  -- v6: the bee that spawned this one (soft reference — no FK, so a parent
  -- may be deleted; delete ORPHANS local children by nulling this, never
  -- cascades).
  parent_id        TEXT,
  -- v21: true when parent_id names a parent owned outside this node. This is
  -- durable provenance, never a local foreign key or a delete-cascade edge.
  parent_external  INTEGER NOT NULL DEFAULT 0 CHECK (parent_external IN (0,1)),
  -- v6: provenance — the bee this one was forked from (soft reference).
  forked_from      TEXT,
  -- v6: one-shot fork seed — the SOURCE's provider session id the first
  -- runtime forks from (claude --resume <seed> --fork-session, codex
  -- thread/fork); cleared once the fork's own session id is recorded.
  fork_seed        TEXT,
  -- v7: the account (accounts.id) this bee runs on — declared intent made
  -- concrete at spawn ('auto' is resolved BEFORE the row is written; never
  -- stored). Soft reference: account.remove refuses while any bee carries
  -- it. The mechanism stays bees.env[HOME_ENV[harness]] = accounts.home_path.
  account          TEXT,
  -- v10: short human display id (CL.a3f2 — harness prefix + hex), minted by
  -- the issuing node at spawn; retained as a legacy alias. The
  -- UUID above stays the canonical id everywhere machines talk.
  handle           TEXT,
  human_ref        TEXT,
  issuing_namespace TEXT,
  -- v22: Cell→checkout placement generation (CAS for bee.move).
  placement_version INTEGER NOT NULL DEFAULT 0,
  -- v22: in-flight bee_moves.id; NULL when idle (complete/failed receipts remain).
  active_move_id   TEXT,
  -- v22: cells.id for the active or retained Cell.
  cell_id          TEXT,
  -- v23: in-flight bee_handoffs.id; NULL when idle (terminal receipts remain).
  active_handoff_id TEXT,
  last_turn_trigger TEXT,
  last_human_output_at INTEGER,
  last_message     TEXT,
  -- v63: running token totals from the transcript projection; NULL = unknown.
  token_totals     TEXT,
  -- v58: the bee kind. agent is an ordinary bee; champion is the incarnation of a
  -- Champion identity (champions.current_bee_id), spawned only by champion.start.
  kind             TEXT NOT NULL DEFAULT 'agent' CHECK (kind IN ('agent','champion'))
) STRICT;
-- Note: 'deleted' never appears as a stored lifecycle — Q1 says delete removes the
-- record row immediately, so a missing row IS the deleted state.
-- These columns exist since v1; additive indexes also repair existing stores.
CREATE INDEX IF NOT EXISTS bees_by_lifecycle ON bees(lifecycle, id);
CREATE INDEX IF NOT EXISTS bees_archived_recent ON bees(archived_at, id) WHERE lifecycle = 'archived';
CREATE INDEX IF NOT EXISTS bees_auto_title_candidates ON bees(lifecycle, id, title)
  WHERE lifecycle = 'active' AND (title IS NULL OR title = '');

CREATE TABLE IF NOT EXISTS runtimes (
  bee_id         TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
  generation     INTEGER NOT NULL CHECK (generation >= 1),
  state          TEXT NOT NULL CHECK (state IN ('booting','running','idle','stopped')),
  exit_cause     TEXT CHECK (exit_cause IN ('clean','crashed','stopped_by_user','stopped_by_system','machine_restart')),
  pid            INTEGER,
  pid_started_at INTEGER,
  -- v9: how this runtime left booting (NULL = it has not). 'synthetic' =
  -- only a driver-minted observation (readyAtSpawn spawn-event booted) —
  -- provisional: the process has proven nothing; its crashed/clean exit
  -- counts against the bee's spawn-failure budget like a booting exit.
  -- 'real' = the adapter parsed actual process output — the contrary
  -- evidence that resets the budget and clears spawn_failed.
  boot_evidence  TEXT CHECK (boot_evidence IN ('synthetic','real')),
  started_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL,
  PRIMARY KEY (bee_id, generation),
  CHECK ((state = 'stopped') = (exit_cause IS NOT NULL))
) STRICT;
-- The runtime side of a daemon snapshot cannot affect a tick when every
-- retained generation is stopped. This partial index also installs on every
-- open, so existing stores gain the absence proof without a format migration.
CREATE INDEX IF NOT EXISTS runtimes_daemon_live
  ON runtimes(bee_id, generation) WHERE state != 'stopped';
CREATE INDEX IF NOT EXISTS runtimes_by_pid ON runtimes(pid) WHERE pid IS NOT NULL;

-- v15: applied cursor into one runner-owned, output-only journal per runtime
-- generation. This is recovery metadata, not a competing lifecycle state.
-- Absence means recovery evidence is unavailable; callers fail closed rather
-- than guessing from transcript history, silence, or elapsed time.
CREATE TABLE IF NOT EXISTS runtime_observation_cursors (
  bee_id     TEXT NOT NULL,
  generation INTEGER NOT NULL,
  cursor      INTEGER NOT NULL CHECK (cursor >= 0),
  updated_at  INTEGER NOT NULL,
  PRIMARY KEY (bee_id, generation),
  FOREIGN KEY (bee_id, generation) REFERENCES runtimes(bee_id, generation) ON DELETE CASCADE
) STRICT;

CREATE TABLE IF NOT EXISTS flags (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  bee_id     TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
  flag       TEXT NOT NULL CHECK (flag IN ('auth_needed','resource_blocked','spawn_failed','node_unreachable')),
  detail     TEXT NOT NULL,
  set_at     INTEGER NOT NULL,
  cleared_at INTEGER,
  -- v17: the provider-declared instant (epoch ms) the block lifts, e.g. a
  -- rate-limit resetsAt. NULL = open-ended; only contrary evidence clears it.
  resets_at  INTEGER,
  error      TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS flags_active ON flags(bee_id, flag) WHERE cleared_at IS NULL;

CREATE TABLE IF NOT EXISTS mailbox (
  id                   INTEGER PRIMARY KEY AUTOINCREMENT,
  bee_id               TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
  sender               TEXT NOT NULL,
  body                 TEXT NOT NULL,
  -- Q2: the reserved tier column. Kept for compat; its ROLE is superseded by
  -- urgency (the 2026-08-18 amendment) and it is consulted by nothing.
  priority             INTEGER NOT NULL DEFAULT 0,
  -- v8: delivery urgency — governs WHEN a message becomes eligible for
  -- delivery (now = interrupt then deliver; next = next accept point;
  -- idle = only while the runtime is not running). Never reorders FIFO:
  -- among ELIGIBLE messages, enqueue order (id) wins.
  urgency              TEXT NOT NULL DEFAULT 'next' CHECK (urgency IN ('now','next','idle')),
  enqueued_at          INTEGER NOT NULL,
  delivered_at         INTEGER,
  delivered_generation INTEGER,
  human_chat           TEXT,
  sender_kind          TEXT CHECK (sender_kind IN ('human','automation'))
) STRICT;
-- mailbox_undelivered (bee_id, id) was superseded by mailbox_pending_metadata
-- (same prefix and partial predicate, wider covering payload); the store
-- drops it post-migration on open.

-- Delivered-history arm of listMessages' two-arm UNION ALL read. A
-- delivered-only partial index can serve no pending-predicate statement
-- (disjoint predicates), so it cannot steal any plan from
-- mailbox_pending_metadata. Entries are added at markDelivered, never at
-- send — the predicate is still EVALUATED on every mailbox insert; zero
-- ENTRY mutation on send is the claim, not zero CPU cost. Mail canceled
-- before delivery never enters. Implicit trailing rowid keeps each bee's
-- entries in id order, so the union's arms merge without a sort.
CREATE INDEX IF NOT EXISTS mailbox_delivered_by_bee
  ON mailbox(bee_id) WHERE delivered_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS commands (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  verb              TEXT NOT NULL CHECK (verb IN ('spawn','send_wake','stop','revive','archive','unarchive','delete','reconnect_tools')),
  bee_id            TEXT NOT NULL,
  args              TEXT NOT NULL DEFAULT '{}',
  target_generation INTEGER,
  status            TEXT NOT NULL CHECK (status IN ('queued','running','done','failed')),
  attempts          INTEGER NOT NULL DEFAULT 0,
  next_attempt_at   INTEGER NOT NULL,
  enqueued_at       INTEGER NOT NULL,
  finished_at       INTEGER,
  failure_cause     TEXT CHECK (failure_cause IN ('auth_needed','resource_blocked','spawn_failed','node_unreachable')),
  idempotency_key   TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS commands_ready ON commands(status, next_attempt_at, id);
-- bee_id, status, and id have existed since v1, so these indexes install
-- additively on every open without changing the schema format version.
CREATE INDEX IF NOT EXISTS commands_by_bee ON commands(bee_id, id);
CREATE INDEX IF NOT EXISTS commands_by_bee_status ON commands(bee_id, status, id);
-- Stop-recovery probe (hasStopThenReviveRequest): seek (bee, generation)
-- among the stop rows that can carry restart intent instead of walking the
-- bee's whole settled-status bucket. Deliberately NO JSON expression — the
-- index build never parses historical args, so malformed legacy args cannot
-- fail an open; the json_type test stays a residual row filter. A history
-- concentrated in ONE generation keeps that residual (every bucket row still
-- pays the filter); the win is spread generations, mixed verbs, and
-- off-bucket negatives.
CREATE INDEX IF NOT EXISTS commands_stop_recovery
  ON commands(bee_id, target_generation) WHERE verb = 'stop' AND status IN ('done','running');
-- The UNIQUE (partial) index on commands.idempotency_key lives in
-- IDEMPOTENCY_INDEX_SQL below: it can only be created once the column exists,
-- which on a migrated v1 store happens in the constructor's migration step.

-- v3/v4 additive columns on bees, applied by the constructor's migration step
-- to stores created before them (CREATE TABLE IF NOT EXISTS leaves an existing
-- table's shape alone). Order matters for nothing; each is added iff missing.

-- Spec 06 §4.2 one-key idempotency: RPC mutation results recorded by key so a
-- replayed mutation (same caller-supplied idempotencyKey) answers with the
-- ORIGINAL outcome instead of executing twice. Not part of StateDump/audit
-- replay (infrastructure, like meta). Bounded: the store keeps the newest
-- maxRpcIdempotencyRows rows (default 10 000) and evicts the oldest beyond
-- that — v2 never prunes command rows today, so this table (not command-row
-- retention) is the dedup memory that outlives any future pruning.
CREATE TABLE IF NOT EXISTS rpc_idempotency (
  key        TEXT PRIMARY KEY,
  verb       TEXT NOT NULL,
  command_id INTEGER,
  result     TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS rpc_idempotency_created_at ON rpc_idempotency(created_at);

-- v6: a bee's question to the operator (spec: pre-flip verbs). Open until
-- answered; the answer is ALSO delivered to the bee as an ordinary mailbox
-- message (delivery_message_id) so the bee learns it through the one channel.
${QUESTIONS_TABLE_SQL}

CREATE TABLE IF NOT EXISTS question_dismiss_receipts (
  key TEXT PRIMARY KEY,
  bee_id TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
  question_id TEXT NOT NULL,
  result TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS question_withdraw_receipts (
  bee_id TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  question_id TEXT NOT NULL,
  result TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (bee_id, key)
) STRICT;

-- v6: seals — a bee's structured "here is what I did" record (metadata only:
-- title/body/refs), tied to the generation that sealed.
CREATE TABLE IF NOT EXISTS seals (
  id         TEXT PRIMARY KEY,
  bee_id     TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
  generation INTEGER,
  title      TEXT NOT NULL,
  body       TEXT NOT NULL,
  refs       TEXT NOT NULL DEFAULT '[]',
  created_at INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS seals_bee ON seals(bee_id, created_at);

-- v7 (spec 08): accounts — a provider login identity (the WHO). One account
-- = one run-home (home_path, the WHERE); every bee on the account shares it.
-- status: ok | auth_needed (adapter/login evidence) | paused (operator: out
-- of the auto pool; explicit spawn refused). status_reason: why the status
-- last changed. refresh_token_expires_at: when the provider login itself
-- ends (v35; null = the provider never said). penalty: operator hint added to
-- the selector's effective weekly load. exhausted_at: last rate-limit
-- exhaustion evidence (rotation cool-off).
CREATE TABLE IF NOT EXISTS accounts (
  id            TEXT PRIMARY KEY,
  source        TEXT NOT NULL DEFAULT 'local' CHECK (source IN ('local','leased')),
  leased_from   TEXT,
  harness       TEXT NOT NULL,
  home_path     TEXT NOT NULL,
  label         TEXT NOT NULL,
  status        TEXT NOT NULL CHECK (status IN ('ok','auth_needed','paused')),
  status_reason TEXT,
  refresh_token_expires_at INTEGER,
  penalty       INTEGER NOT NULL DEFAULT 0,
  weekly_ceiling INTEGER CHECK (weekly_ceiling IS NULL OR (weekly_ceiling BETWEEN 1 AND 100)),
  last_login_at INTEGER,
  exhausted_at  INTEGER,
  paused_by     TEXT CHECK (paused_by IS NULL OR paused_by IN ('operator','quota','lease')),
  paused_owner  TEXT,
  paused_at     INTEGER,
  native        INTEGER NOT NULL DEFAULT 0 CHECK (native IN (0,1)),
  share_id      TEXT,
  share_epoch   INTEGER CHECK (share_epoch IS NULL OR share_epoch >= 1),
  claude_ai_connectors TEXT CHECK (claude_ai_connectors IS NULL OR claude_ai_connectors IN ('off','champions','personal')),
  added_at      INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS accounts_harness ON accounts(harness, added_at, id);

-- v27: opt-in Claude credential authority. Secrets remain in the private vault.
${ACCOUNT_CREDENTIAL_AUTHORITIES_TABLE_SQL}
${ACCOUNT_CREDENTIAL_ATTENTION_TABLE_SQL}
CREATE TABLE IF NOT EXISTS credential_handoffs (
  handoff_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('source','destination')),
  account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('exported','preparing','prepared','committed','adopting','adopted','failed','aborted','confirmed','stood_down')),
  record TEXT NOT NULL,
  PRIMARY KEY (handoff_id, role)
) STRICT;
CREATE INDEX IF NOT EXISTS credential_handoffs_account ON credential_handoffs(account);
CREATE INDEX IF NOT EXISTS credential_handoffs_state ON credential_handoffs(state,role);
CREATE TABLE IF NOT EXISTS credential_handoff_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  handoff_id TEXT NOT NULL,
  role TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('exported','preparing','prepared','committed','adopting','adopted','failed','aborted','confirmed','stood_down')),
  at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS credential_authority_epochs (
  account TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  epoch INTEGER NOT NULL,
  demoted INTEGER NOT NULL DEFAULT 0 CHECK (demoted IN (0,1))
) STRICT;


-- v7: the latest limits snapshot per account (one row, replaced on fetch).
-- Percentages are provider "used%" per window; *_resets_at epoch ms;
-- *_minutes the window length when known (pace needs it). readable = the
-- fetch answered (0 = the fetch failed; error says why; the selector ranks
-- unreadable accounts last).
${ACCOUNT_LIMITS_TABLE_SQL}
-- v7: durable selector cursors. The bare harness key is auto's near-tie
-- rotation; rr:<harness> is the explicit registration-order selector.
CREATE TABLE IF NOT EXISTS selection_cursors (
  harness         TEXT PRIMARY KEY,
  last_account_id TEXT NOT NULL,
  updated_at      INTEGER NOT NULL
) STRICT;

-- v16: account login flows — the daemon-owned sign-in record clients
-- mirror (hive_login_flows). One ACTIVE flow per account at a time; terminal
-- rows are pruned to the latest per account. methods / input_fields / error
-- are JSON documents of safe descriptors; no column ever holds a secret.
CREATE TABLE IF NOT EXISTS login_flows (
  id                TEXT PRIMARY KEY,
  account           TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  harness           TEXT NOT NULL,
  provider          TEXT,
  revision          INTEGER NOT NULL DEFAULT 1,
  method_id         TEXT,
  methods           TEXT NOT NULL DEFAULT '[]',
  phase             TEXT NOT NULL CHECK (phase IN ('starting','waiting_browser','waiting_device','waiting_input','validating','succeeded','failed','cancelled','expired','interrupted')),
  detail            TEXT,
  authorization_url TEXT,
  user_code         TEXT,
  input_fields      TEXT NOT NULL DEFAULT '[]',
  error             TEXT,
  retryable         INTEGER NOT NULL DEFAULT 0 CHECK (retryable IN (0,1)),
  remote            INTEGER NOT NULL DEFAULT 0 CHECK (remote IN (0,1)),
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL,
  expires_at        INTEGER NOT NULL,
  completed_at      INTEGER
) STRICT;
CREATE INDEX IF NOT EXISTS login_flows_account ON login_flows(account, created_at);

-- v11: agent task lists. Bee lists (bee:id) cascade with the bee;
-- shared lists (shared:name) have bee_id NULL. sort_order is the FIFO
-- rank (bisect-on-move). Mailbox delivery of a fed task is recorded on
-- mailbox_message_id (the carrying undelivered row, cancelled if the task
-- closes while still queued).
CREATE TABLE IF NOT EXISTS tasks (
  id                  TEXT PRIMARY KEY,
  list                TEXT NOT NULL,
  bee_id              TEXT REFERENCES bees(id) ON DELETE CASCADE,
  title               TEXT NOT NULL,
  body                TEXT,
  context             TEXT,
  origin_kind         TEXT NOT NULL CHECK (origin_kind IN ('user','self','bee')),
  origin_sender       TEXT NOT NULL,
  auto                INTEGER NOT NULL CHECK (auto IN (0,1)),
  status              TEXT NOT NULL CHECK (status IN ('pending','queued','in-progress','done','blocked','cancelled')),
  claimed_by          TEXT,
  sort_order          REAL NOT NULL,
  quest_id            TEXT,
  mailbox_message_id  INTEGER,
  fed_at              INTEGER,
  stalled_at          INTEGER,
  blocked_reason      TEXT,
  created_at          INTEGER NOT NULL,
  updated_at          INTEGER NOT NULL,
  closed_at           INTEGER
) STRICT;
CREATE INDEX IF NOT EXISTS tasks_list ON tasks(list, sort_order, id);
CREATE INDEX IF NOT EXISTS tasks_bee ON tasks(bee_id, sort_order, id) WHERE bee_id IS NOT NULL;

-- v11: per-bee auto-supply config. Missing row = off / limit 5 / feeds 0.
-- on is the human gate; paused is the breaker (cleared only by --on).
CREATE TABLE IF NOT EXISTS task_supply (
  bee_id     TEXT PRIMARY KEY REFERENCES bees(id) ON DELETE CASCADE,
  enabled    INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  feed_limit INTEGER NOT NULL DEFAULT 5,
  feeds      INTEGER NOT NULL DEFAULT 0,
  paused     INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0,1))
) STRICT;

-- v14: append-only automatic-naming telemetry. bee_id is deliberately a soft
-- reference: deleting a bee must not erase spend history. Prices are stored as
-- integer nano-USD per token alongside the derived total, so historical cost
-- never changes when a model's published rates change later.
CREATE TABLE IF NOT EXISTS naming_usage (
  id                           INTEGER PRIMARY KEY AUTOINCREMENT,
  bee_id                       TEXT,
  backend                      TEXT NOT NULL,
  provider                     TEXT NOT NULL,
  model                        TEXT NOT NULL,
  status                       TEXT NOT NULL CHECK (status IN ('succeeded','failed')),
  latency_ms                   INTEGER NOT NULL CHECK (latency_ms >= 0),
  input_tokens                 INTEGER CHECK (input_tokens IS NULL OR input_tokens >= 0),
  cached_input_tokens          INTEGER CHECK (cached_input_tokens IS NULL OR cached_input_tokens >= 0),
  cache_write_input_tokens     INTEGER CHECK (cache_write_input_tokens IS NULL OR cache_write_input_tokens >= 0),
  output_tokens                INTEGER CHECK (output_tokens IS NULL OR output_tokens >= 0),
  reasoning_tokens             INTEGER CHECK (reasoning_tokens IS NULL OR reasoning_tokens >= 0),
  total_tokens                 INTEGER CHECK (total_tokens IS NULL OR total_tokens >= 0),
  input_rate_nano_usd          INTEGER CHECK (input_rate_nano_usd IS NULL OR input_rate_nano_usd >= 0),
  cached_input_rate_nano_usd   INTEGER CHECK (cached_input_rate_nano_usd IS NULL OR cached_input_rate_nano_usd >= 0),
  cache_write_rate_nano_usd    INTEGER CHECK (cache_write_rate_nano_usd IS NULL OR cache_write_rate_nano_usd >= 0),
  output_rate_nano_usd         INTEGER CHECK (output_rate_nano_usd IS NULL OR output_rate_nano_usd >= 0),
  estimated_cost_nano_usd      INTEGER CHECK (estimated_cost_nano_usd IS NULL OR estimated_cost_nano_usd >= 0),
  response_id                  TEXT,
  request_id                   TEXT,
  error                        TEXT,
  recorded_at                  INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS naming_usage_recorded ON naming_usage(recorded_at, id);
CREATE INDEX IF NOT EXISTS naming_usage_bee ON naming_usage(bee_id, recorded_at) WHERE bee_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS audit (
  seq     INTEGER PRIMARY KEY AUTOINCREMENT,
  ts      INTEGER NOT NULL,
  kind    TEXT NOT NULL,
  bee_id  TEXT,
  payload TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS audit_by_bee
  ON audit(bee_id) WHERE bee_id IS NOT NULL;

-- Templates (spec 06 §1.4.1): hive-owned registry; scope + source are data on the
-- row; names are unique per scope.
CREATE TABLE IF NOT EXISTS templates (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  scope            TEXT NOT NULL CHECK (scope IN ('personal','team','repo')),
  source           TEXT NOT NULL,
  description      TEXT,
  agent            TEXT NOT NULL,
  substrate        TEXT,
  model            TEXT,
  effort           TEXT,
  args             TEXT NOT NULL DEFAULT '[]',
  prompt           TEXT NOT NULL,
  preamble         TEXT,
  preamble_enabled INTEGER NOT NULL DEFAULT 1 CHECK (preamble_enabled IN (0,1)),
  cwd_policy       TEXT NOT NULL CHECK (cwd_policy IN ('caller','fixed')),
  cwd              TEXT,
  env              TEXT NOT NULL DEFAULT '{}',
  account          TEXT,
  yolo             INTEGER NOT NULL DEFAULT 0 CHECK (yolo IN (0,1)),
  tags             TEXT NOT NULL DEFAULT '[]',
  created_at       INTEGER NOT NULL,
  updated_at       INTEGER NOT NULL,
  CHECK ((cwd_policy = 'fixed') = (cwd IS NOT NULL)),
  UNIQUE (scope, name)
) STRICT;

CREATE TABLE IF NOT EXISTS cells (
  id              TEXT PRIMARY KEY,
  source_bee_id   TEXT NOT NULL,
  state           TEXT NOT NULL CHECK (state IN ('active','retained','evicted','removing','removed')),
  git_common_dir  TEXT NOT NULL,
  object_format   TEXT NOT NULL CHECK (object_format IN ('sha1','sha256')),
  origin_repo     TEXT NOT NULL,
  sha             TEXT NOT NULL,
  wrapper         TEXT NOT NULL,
  space_name      TEXT NOT NULL,
  space_dir       TEXT NOT NULL,
  sandbox         INTEGER,
  created_at      INTEGER NOT NULL,
  retained_at     INTEGER,
  removed_at      INTEGER,
  evicted_at      INTEGER,
  evicted_head    TEXT
) STRICT;

CREATE TABLE IF NOT EXISTS bee_moves (
  id                    TEXT PRIMARY KEY,
  bee_id                TEXT NOT NULL,
  idempotency_key       TEXT NOT NULL UNIQUE,
  request_hash          TEXT NOT NULL,
  phase                 TEXT NOT NULL CHECK (phase IN ('stopping','placing','starting','complete','failed')),
  source_generation     INTEGER NOT NULL,
  from_cwd              TEXT NOT NULL,
  from_substrate        TEXT NOT NULL,
  to_cwd                TEXT NOT NULL,
  to_substrate          TEXT NOT NULL DEFAULT 'hsr',
  retained_cell_id      TEXT NOT NULL,
  stop_command_key      TEXT NOT NULL,
  revive_command_key    TEXT NOT NULL,
  placement_version     INTEGER NOT NULL,
  instructions_pending  INTEGER NOT NULL DEFAULT 1,
  instructions_applied  INTEGER NOT NULL DEFAULT 0,
  failure_json          TEXT,
  observed_head         TEXT NOT NULL DEFAULT '',
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL
) STRICT;

CREATE TABLE IF NOT EXISTS cell_ops (
  id              TEXT PRIMARY KEY,
  cell_id         TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('exec','remove')),
  idempotency_key TEXT NOT NULL UNIQUE,
  request_hash    TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('queued','running','done','failed','outcome_unknown')),
  argv_json       TEXT,
  cwd             TEXT,
  timeout_ms      INTEGER,
  pid             INTEGER,
  pid_started_at  INTEGER,
  exit_code       INTEGER,
  stdout          TEXT NOT NULL DEFAULT '',
  stderr          TEXT NOT NULL DEFAULT '',
  truncated       INTEGER NOT NULL DEFAULT 0,
  failure         TEXT,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
) STRICT;
`;

/**
 * One key = one command, enforced by the database (spec 06 §4.2). Partial so
 * the column stays nullable: internal enqueues (send_wake, loop policy stops)
 * carry no key.
 */
/**
 * Additive columns on `bees` since v2 — name → ADD COLUMN clause (migration =
 * add iff missing). v3: provider_session_id, env, imported_from; v4:
 * spawn_failures; v5: args; v6: parent_id, forked_from, fork_seed; v7:
 * account; v21: parent_external.
 */
export const BEES_ADDITIVE_COLUMNS: ReadonlyArray<readonly [name: string, ddl: string]> = [
  ["auth_control_fence", "auth_control_fence INTEGER NOT NULL DEFAULT 0"],
  ["provider_session_id", "provider_session_id TEXT"],
  ["env", "env TEXT NOT NULL DEFAULT '{}'"],
  ["imported_from", "imported_from TEXT"],
  ["spawn_failures", "spawn_failures INTEGER NOT NULL DEFAULT 0"],
  ["args", "args TEXT"],
  ["parent_id", "parent_id TEXT"],
  ["parent_external", "parent_external INTEGER NOT NULL DEFAULT 0 CHECK (parent_external IN (0,1))"],
  ["forked_from", "forked_from TEXT"],
  ["fork_seed", "fork_seed TEXT"],
  ["account", "account TEXT"],
  ["handle", "handle TEXT"],
  ["human_ref", "human_ref TEXT"],
  ["issuing_namespace", "issuing_namespace TEXT"],
  ["placement_version", "placement_version INTEGER NOT NULL DEFAULT 0"],
  ["active_move_id", "active_move_id TEXT"],
  ["cell_id", "cell_id TEXT"],
  ["active_handoff_id", "active_handoff_id TEXT"],
  ["last_turn_trigger", "last_turn_trigger TEXT"],
  ["last_human_output_at", "last_human_output_at INTEGER"],
  ["last_message", "last_message TEXT"],
  ["token_totals", "token_totals TEXT"],
  ["kind", "kind TEXT NOT NULL DEFAULT 'agent' CHECK (kind IN ('agent','champion'))"],
];

/** Columns carried across the v31 rebuild of `cells` (by name: an ALTER-migrated store may differ in order). */
export const CELLS_V22_COLUMNS = [
  "id", "source_bee_id", "state", "git_common_dir", "object_format", "origin_repo", "sha",
  "wrapper", "space_name", "space_dir", "sandbox", "created_at", "retained_at", "removed_at",
] as const;

export const CELLS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS cells (
  id              TEXT PRIMARY KEY,
  source_bee_id   TEXT NOT NULL,
  state           TEXT NOT NULL CHECK (state IN ('active','retained','evicted','removing','removed')),
  git_common_dir  TEXT NOT NULL,
  object_format   TEXT NOT NULL CHECK (object_format IN ('sha1','sha256')),
  origin_repo     TEXT NOT NULL,
  sha             TEXT NOT NULL,
  wrapper         TEXT NOT NULL,
  space_name      TEXT NOT NULL,
  space_dir       TEXT NOT NULL,
  sandbox         INTEGER,
  created_at      INTEGER NOT NULL,
  retained_at     INTEGER,
  removed_at      INTEGER,
  evicted_at      INTEGER,
  evicted_head    TEXT,
  parked_at       INTEGER,
  wip_sha         TEXT,
  wip_tree        TEXT,
  wip_pushed_at   INTEGER,
  wip_confirmed_at INTEGER,
  work_bundle_at  INTEGER,
  work_bundle_sha TEXT,
  work_bundle_bytes INTEGER,
  hold_reason     TEXT,
  hold_detail     TEXT
) STRICT;
`;

export const CELLS_ADDITIVE_COLUMNS: ReadonlyArray<readonly [name: string, ddl: string]> = [
  ["parked_at", "parked_at INTEGER"],
  ["wip_sha", "wip_sha TEXT"],
  ["wip_tree", "wip_tree TEXT"],
  ["wip_pushed_at", "wip_pushed_at INTEGER"],
  ["wip_confirmed_at", "wip_confirmed_at INTEGER"],
  ["work_bundle_at", "work_bundle_at INTEGER"],
  ["work_bundle_sha", "work_bundle_sha TEXT"],
  ["work_bundle_bytes", "work_bundle_bytes INTEGER"],
  ["hold_reason", "hold_reason TEXT"],
  ["hold_detail", "hold_detail TEXT"],
];

export const BEE_MOVES_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS bee_moves (
  id                    TEXT PRIMARY KEY,
  bee_id                TEXT NOT NULL,
  idempotency_key       TEXT NOT NULL UNIQUE,
  request_hash          TEXT NOT NULL,
  phase                 TEXT NOT NULL CHECK (phase IN ('stopping','placing','starting','complete','failed')),
  source_generation     INTEGER NOT NULL,
  from_cwd              TEXT NOT NULL,
  from_substrate        TEXT NOT NULL,
  to_cwd                TEXT NOT NULL,
  to_substrate          TEXT NOT NULL DEFAULT 'hsr',
  retained_cell_id      TEXT NOT NULL,
  stop_command_key      TEXT NOT NULL,
  revive_command_key    TEXT NOT NULL,
  placement_version     INTEGER NOT NULL,
  instructions_pending  INTEGER NOT NULL DEFAULT 1,
  instructions_applied  INTEGER NOT NULL DEFAULT 0,
  failure_json          TEXT,
  observed_head         TEXT NOT NULL DEFAULT '',
  created_at            INTEGER NOT NULL,
  updated_at            INTEGER NOT NULL
) STRICT;
`;

export const CELL_OPS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS cell_ops (
  id              TEXT PRIMARY KEY,
  cell_id         TEXT NOT NULL,
  kind            TEXT NOT NULL CHECK (kind IN ('exec','remove')),
  idempotency_key TEXT NOT NULL UNIQUE,
  request_hash    TEXT NOT NULL,
  status          TEXT NOT NULL CHECK (status IN ('queued','running','done','failed','outcome_unknown')),
  argv_json       TEXT,
  cwd             TEXT,
  timeout_ms      INTEGER,
  pid             INTEGER,
  pid_started_at  INTEGER,
  exit_code       INTEGER,
  stdout          TEXT NOT NULL DEFAULT '',
  stderr          TEXT NOT NULL DEFAULT '',
  truncated       INTEGER NOT NULL DEFAULT 0,
  failure         TEXT,
  created_at      INTEGER NOT NULL,
  updated_at      INTEGER NOT NULL
) STRICT;
`;

/**
 * v30 — legacy handles are non-unique aliases when issued by different installations.
 * Qualified references and permanent reservations carry uniqueness. Partial;
 * created after the column migration, like the idempotency index.
 */
export const HANDLE_INDEX_SQL =
  "CREATE INDEX IF NOT EXISTS bees_handle ON bees(handle) WHERE handle IS NOT NULL;";

/**
 * v22 — at most one in-flight move pointer per bee. Created after additive
 * `bees.active_move_id` so a v20 store is not indexed before the column exists.
 */
export const BEES_ACTIVE_MOVE_INDEX_SQL =
  "CREATE UNIQUE INDEX IF NOT EXISTS bees_one_active_move ON bees(active_move_id) WHERE active_move_id IS NOT NULL;";

/** v23 — at most one in-flight handoff pointer per bee (after the additive column). */
export const BEES_ACTIVE_HANDOFF_INDEX_SQL =
  "CREATE UNIQUE INDEX IF NOT EXISTS bees_one_active_handoff ON bees(active_handoff_id) WHERE active_handoff_id IS NOT NULL;";

/**
 * v23 — handoff receipts. One row per admitted handoff; `active_handoff_id`
 * on the bee points at the in-flight one. Sides are recorded verbatim at
 * admission so a receipt stays readable after the bee changes again.
 */
export const BEE_HANDOFFS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS bee_handoffs (
  id                         TEXT PRIMARY KEY,
  bee_id                     TEXT NOT NULL,
  idempotency_key            TEXT NOT NULL UNIQUE,
  request_hash               TEXT NOT NULL,
  phase                      TEXT NOT NULL CHECK (phase IN ('stopping','summarizing','starting','complete','failed')),
  source_generation          INTEGER NOT NULL,
  target_generation          INTEGER,
  from_agent                 TEXT NOT NULL,
  from_args                  TEXT,
  from_account               TEXT,
  from_provider_session_id   TEXT,
  from_segment_id            TEXT NOT NULL,
  to_agent                   TEXT NOT NULL,
  to_args                    TEXT,
  to_account                 TEXT,
  to_segment_id              TEXT,
  to_env                     TEXT NOT NULL DEFAULT '{}',
  to_session_log_path        TEXT,
  instruction                TEXT,
  stop_at                    TEXT NOT NULL CHECK (stop_at IN ('idle','now')),
  wake                       TEXT NOT NULL DEFAULT 'now' CHECK (wake IN ('now','on_mail')),
  seed                       TEXT NOT NULL DEFAULT 'extractive' CHECK (seed IN ('extractive','none')),
  source_was_live            INTEGER NOT NULL DEFAULT 0 CHECK (source_was_live IN (0,1)),
  stop_command_key           TEXT NOT NULL,
  revive_command_key         TEXT NOT NULL,
  seed_message_id            INTEGER,
  context_json               TEXT,
  failure_json               TEXT,
  created_at                 INTEGER NOT NULL,
  updated_at                 INTEGER NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS bee_handoffs_bee ON bee_handoffs(bee_id, created_at);
`;

/**
 * v52 (H4) — transcript segment objects: the content-addressed raw + projected
 * chunks of a bee's session log that Honeybee cuts at turn end and on rotation
 * and pushes to the workspace object store, plus the per-bee cut cursor.
 * Pointer rows Apiary mirrors (same columns as its hive_transcript_segment_objects).
 * Additive: CREATE TABLE IF NOT EXISTS ×2; cascades with the bee.
 */
export const CHAMPIONS_SQL = `
CREATE TABLE IF NOT EXISTS champions (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  agent          TEXT NOT NULL,
  home           TEXT NOT NULL,
  template_id    TEXT,
  model          TEXT,
  effort         TEXT,
  current_bee_id TEXT,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL,
  archived_at    INTEGER,
  epoch          INTEGER NOT NULL DEFAULT 0,
  fenced_at      INTEGER
) STRICT;
CREATE INDEX IF NOT EXISTS champions_current_bee ON champions(current_bee_id);
CREATE TABLE IF NOT EXISTS champion_home_objects (
  id          TEXT PRIMARY KEY,
  champion_id TEXT NOT NULL,
  ref         TEXT NOT NULL,
  bytes       INTEGER NOT NULL,
  size        INTEGER NOT NULL,
  files       INTEGER NOT NULL,
  skipped     INTEGER NOT NULL,
  closed_at   INTEGER NOT NULL,
  epoch       INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX IF NOT EXISTS champion_home_objects_champion ON champion_home_objects(champion_id, closed_at);
`;

export const GATEWAYS_SQL = `
CREATE TABLE IF NOT EXISTS gateways (
  name          TEXT PRIMARY KEY,
  url           TEXT NOT NULL,
  token_issuer  TEXT,
  principal     TEXT NOT NULL,
  registered_at INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS skill_tree (
  id           INTEGER PRIMARY KEY CHECK (id = 1),
  digest       TEXT NOT NULL,
  files        INTEGER NOT NULL,
  bytes        INTEGER NOT NULL,
  principal    TEXT NOT NULL,
  installed_at INTEGER NOT NULL
) STRICT;
`;

export const BEE_RESUME_BUNDLES_SQL = `
CREATE TABLE IF NOT EXISTS bee_resume_bundles (
  id                  TEXT PRIMARY KEY,
  bee_id              TEXT NOT NULL,
  generation          INTEGER NOT NULL,
  harness             TEXT NOT NULL,
  provider_session_id TEXT NOT NULL,
  cwd                 TEXT NOT NULL,
  state_key           TEXT,
  scope               TEXT,
  ref                 TEXT NOT NULL,
  digest              TEXT NOT NULL,
  key_id              TEXT NOT NULL DEFAULT '',
  bytes               INTEGER NOT NULL,
  size                INTEGER NOT NULL,
  files               INTEGER NOT NULL,
  closed_at           INTEGER NOT NULL,
  epoch               INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX IF NOT EXISTS bee_resume_bundles_bee ON bee_resume_bundles(bee_id, closed_at);
CREATE TABLE IF NOT EXISTS bee_epochs (
  bee_id    TEXT PRIMARY KEY,
  epoch     INTEGER NOT NULL DEFAULT 0,
  fenced_at INTEGER
) STRICT;
`;

/** v63: additive `transcript_segment_cursors` columns. */
export const TRANSCRIPT_SEGMENT_CURSOR_ADDITIVE_COLUMNS: ReadonlyArray<readonly [name: string, ddl: string]> = [
  ["token_tally", "token_tally TEXT"],
];

export const TRANSCRIPT_SEGMENT_OBJECTS_SQL = `
CREATE TABLE IF NOT EXISTS transcript_segment_objects (
  id                 TEXT PRIMARY KEY,
  bee_id             TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
  ordinal            INTEGER NOT NULL CHECK (ordinal >= 0),
  first_line         INTEGER NOT NULL,
  last_line          INTEGER NOT NULL,
  byte_start         INTEGER NOT NULL,
  byte_end           INTEGER NOT NULL,
  harness            TEXT NOT NULL,
  raw_ref            TEXT NOT NULL,
  raw_size           INTEGER NOT NULL,
  raw_bytes          INTEGER NOT NULL,
  projected_ref      TEXT NOT NULL,
  projected_size     INTEGER NOT NULL,
  projected_bytes    INTEGER NOT NULL,
  projection_version INTEGER NOT NULL,
  digest             TEXT NOT NULL,
  closed_at          INTEGER NOT NULL,
  epoch              TEXT,
  path               TEXT NOT NULL,
  log_segment_id     TEXT,
  UNIQUE (bee_id, ordinal)
) STRICT;
CREATE INDEX IF NOT EXISTS transcript_segment_objects_bee_last ON transcript_segment_objects(bee_id, last_line);
CREATE TABLE IF NOT EXISTS transcript_segment_cursors (
  bee_id               TEXT PRIMARY KEY REFERENCES bees(id) ON DELETE CASCADE,
  path                 TEXT NOT NULL,
  line_no              INTEGER NOT NULL,
  byte_offset          INTEGER NOT NULL,
  epoch                TEXT,
  projector_checkpoint TEXT,
  updated_at           INTEGER NOT NULL,
  token_tally          TEXT
) STRICT;
`;

/**
 * v23 — transcript segments: the (harness, provider thread, generation
 * range, path) runs Apiary parses to rebuild one conversation across
 * handoffs. Cascades with the bee (derived transcript data).
 */
export const TRANSCRIPT_SEGMENTS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS transcript_segments (
  id                   TEXT PRIMARY KEY,
  bee_id               TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
  ordinal              INTEGER NOT NULL CHECK (ordinal >= 0),
  harness              TEXT NOT NULL,
  provider_session_id  TEXT,
  from_generation      INTEGER NOT NULL CHECK (from_generation >= 1),
  to_generation        INTEGER,
  path                 TEXT,
  handoff_id           TEXT,
  created_at           INTEGER NOT NULL,
  closed_at            INTEGER,
  UNIQUE (bee_id, ordinal)
) STRICT;
`;

/**
 * v24 — the per-bee action queue. One row per accepted action instance.
 * `position` orders the bee's lane (unique per bee; reorder rewrites the
 * queued subset). The definition snapshot and raw inputs are immutable after
 * acceptance; everything else is execution state. The attempt token is the
 * capability a reporter must present and never leaves the store.
 */
export const ACTIONS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS actions (
  id                   TEXT PRIMARY KEY,
  bee_id               TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
  position             INTEGER NOT NULL,
  client_ref           TEXT,
  kind                 TEXT NOT NULL,
  definition_version   INTEGER NOT NULL,
  executor             TEXT NOT NULL CHECK (executor IN ('agent','cell.capture','lifecycle.archive','external')),
  title                TEXT NOT NULL,
  definition_json      TEXT NOT NULL,
  inputs_json          TEXT NOT NULL,
  resolved_inputs_json TEXT,
  status               TEXT NOT NULL CHECK (status IN ('queued','running','waiting','succeeded','failed','cancelled')),
  waiting_reason       TEXT CHECK (waiting_reason IN ('input','executor','uncertain')),
  waiting_detail       TEXT,
  attempt              INTEGER NOT NULL DEFAULT 0,
  attempt_token        TEXT,
  dispatch_json        TEXT,
  dispatch_message_id  INTEGER,
  operation_key        TEXT,
  progress_json        TEXT,
  question_id          TEXT,
  result_json          TEXT,
  failure_json         TEXT,
  attempts_json        TEXT NOT NULL DEFAULT '[]',
  enqueue_key          TEXT NOT NULL,
  created_at           INTEGER NOT NULL,
  updated_at           INTEGER NOT NULL,
  finished_at          INTEGER,
  UNIQUE (bee_id, position)
) STRICT;
CREATE INDEX IF NOT EXISTS actions_bee_status ON actions(bee_id, status, position);
CREATE INDEX IF NOT EXISTS actions_open ON actions(bee_id, position) WHERE status IN ('queued','running','waiting');
CREATE INDEX IF NOT EXISTS actions_dispatch_message ON actions(dispatch_message_id) WHERE dispatch_message_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS actions_question ON actions(question_id) WHERE question_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS action_queues (
  bee_id        TEXT PRIMARY KEY REFERENCES bees(id) ON DELETE CASCADE,
  paused        INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0,1)),
  paused_at     INTEGER,
  next_position INTEGER NOT NULL DEFAULT 1,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS action_enqueues (
  idempotency_key TEXT PRIMARY KEY,
  request_hash    TEXT NOT NULL,
  bee_id          TEXT NOT NULL,
  action_ids_json TEXT NOT NULL,
  created_at      INTEGER NOT NULL
) STRICT;
`;

/**
 * Covering source for the daemon's body-free pending-metadata projections
 * (readI1PendingSnapshot / readDaemonWork): every column those queries touch
 * is in the key, so held large bodies are never fetched per tick. The
 * trailing `delivered_at` key is REQUIRED for the covering plan — the query
 * text references it, and a partial index's WHERE clause does not satisfy a
 * column reference. No body and no JSON expression, ever. Created after the
 * v8 additive `mailbox.urgency` column, so a pre-v8 store is migrated before
 * it is indexed.
 */
export const MAILBOX_PENDING_METADATA_INDEX_SQL =
  "CREATE INDEX IF NOT EXISTS mailbox_pending_metadata ON mailbox(bee_id, id, urgency, enqueued_at, delivered_at) WHERE delivered_at IS NULL;";

/**
 * Additive columns on `mailbox` since v7 — same add-iff-missing discipline as
 * BEES_ADDITIVE_COLUMNS. v8: urgency.
 */
export const MAIL_BATCHING_SQL = `
CREATE TABLE IF NOT EXISTS mail_batching_policies (
 bee_id TEXT PRIMARY KEY REFERENCES bees(id) ON DELETE CASCADE,
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), updated_at INTEGER
) STRICT;
CREATE TABLE IF NOT EXISTS mail_batches (
 id TEXT PRIMARY KEY, bee_id TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
 row_json TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS mail_batches_bee ON mail_batches(bee_id,id);
`;

export const HUMAN_FIRST_SQL = `
CREATE TABLE IF NOT EXISTS human_first_policies (
 bee_id TEXT PRIMARY KEY REFERENCES bees(id) ON DELETE CASCADE,
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 updated_at INTEGER,
 last_human_received_at INTEGER
) STRICT;
CREATE TABLE IF NOT EXISTS human_chat_admissions (
 idempotency_key TEXT PRIMARY KEY,
 authority_id TEXT NOT NULL,
 admission_id TEXT NOT NULL,
 bee_id TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
 body_sha256 TEXT NOT NULL,
 policy_enabled INTEGER,
 message_id INTEGER NOT NULL,
 UNIQUE(authority_id, admission_id)
) STRICT;
`;

export const MAILBOX_ADDITIVE_COLUMNS: ReadonlyArray<readonly [name: string, ddl: string]> = [
  ["urgency", "urgency TEXT NOT NULL DEFAULT 'next' CHECK (urgency IN ('now','next','idle'))"],
  ["human_chat", "human_chat TEXT"],
  ["automation_kind", "automation_kind TEXT"],
  ["automation_ref", "automation_ref TEXT"],
  ["automation_reference", "automation_reference TEXT"],
  ["mail_batch_id", "mail_batch_id TEXT"],
  ["sender_kind", "sender_kind TEXT CHECK (sender_kind IN ('human','automation'))"],
  ["queue_order", "queue_order INTEGER"],
  ["replaces_message_id", "replaces_message_id INTEGER"],
];

/**
 * Additive columns on `runtimes` since v8 — same add-iff-missing discipline.
 * v9: boot_evidence.
 */
/**
 * Additive `flags` columns (v17: resets_at — provider-declared expiry; v62: error — typed refusal JSON).
 */
export const FLAGS_ADDITIVE_COLUMNS: ReadonlyArray<readonly [name: string, ddl: string]> = [
  ["resets_at", "resets_at INTEGER"],
  ["error", "error TEXT"],
];

/** Installed after additive migration: pre-v17 flags have no resets_at column. */
export const FLAGS_EXPIRY_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS flags_due ON flags(resets_at, id)
WHERE cleared_at IS NULL AND resets_at IS NOT NULL;
`;

/**
 * v18 mail-history indexes. They are ensured after additive migrations because
 * paging selects `mail.enqueued` and lifecycle folds need direct point seeks.
 */
export const MAIL_HISTORY_INDEX_SQL = `
CREATE INDEX IF NOT EXISTS audit_mail_enqueued_seq
  ON audit(seq DESC) WHERE kind = 'mail.enqueued';
CREATE INDEX IF NOT EXISTS audit_mail_delivered_message_seq
  ON audit(CAST(json_extract(payload, '$.messageId') AS INTEGER), seq DESC)
  WHERE kind = 'mail.delivered';
CREATE INDEX IF NOT EXISTS audit_mail_expedited_message_seq
  ON audit(CAST(json_extract(payload, '$.messageId') AS INTEGER), seq DESC)
  WHERE kind = 'mail.expedited';
CREATE INDEX IF NOT EXISTS audit_mail_canceled_message_seq
  ON audit(CAST(json_extract(payload, '$.messageId') AS INTEGER), seq DESC)
  WHERE kind = 'mail.canceled';
CREATE INDEX IF NOT EXISTS audit_bee_deleted_bee_seq
  ON audit(bee_id, seq DESC)
  WHERE kind = 'bee.deleted';
`;

/**
 * Send-time history: ids and metadata. Sender and body are read from the
 * mailbox row; the bounded copy here is filled only when that row is removed
 * (cancelled or replaced). Undelivered mail is the queue and is never pruned;
 * delivered and cancelled mail lives as long as its bee; deleting a bee
 * removes its mailbox rows and these rows in the same transaction.
 */
export const MAIL_HISTORY_PROJECTION_SQL = `
CREATE TABLE IF NOT EXISTS mail_history_enqueues (
  seq              INTEGER PRIMARY KEY,
  message_id       INTEGER NOT NULL UNIQUE,
  bee_id            TEXT NOT NULL,
  origin            TEXT NOT NULL CHECK (origin IN ('mail.send','spawn.prompt','legacy.unknown','handoff.seed','action.dispatch','auth.resume','quota.resume')),
  sender            BLOB NOT NULL,
  sender_truncated  INTEGER NOT NULL CHECK (sender_truncated IN (0, 1)),
  body              BLOB NOT NULL,
  body_truncated    INTEGER NOT NULL CHECK (body_truncated IN (0, 1)),
  priority          INTEGER NOT NULL,
  urgency           TEXT NOT NULL CHECK (urgency IN ('now','next','idle')),
  enqueued_at       INTEGER NOT NULL
) STRICT;
`;

export const MAIL_HISTORY_BEE_INDEX_SQL = "CREATE INDEX IF NOT EXISTS mail_history_enqueues_by_bee ON mail_history_enqueues(bee_id)";

export const BEE_HANDOFFS_ADDITIVE_COLUMNS: ReadonlyArray<readonly [name: string, ddl: string]> = [
  ["wake", "wake TEXT NOT NULL DEFAULT 'now' CHECK (wake IN ('now','on_mail'))"],
  ["seed", "seed TEXT NOT NULL DEFAULT 'extractive' CHECK (seed IN ('extractive','none'))"],
];

export const RUNTIMES_ADDITIVE_COLUMNS: ReadonlyArray<readonly [name: string, ddl: string]> = [
  ["credential_stamp", "credential_stamp TEXT"],
  ["harness_version", "harness_version TEXT"],
  ["boot_evidence", "boot_evidence TEXT CHECK (boot_evidence IN ('synthetic','real'))"],
  ["claude_ai_connectors", "claude_ai_connectors TEXT"],
];

export const ACCOUNTS_CLAUDE_AI_CONNECTORS_DDL = "claude_ai_connectors TEXT CHECK (claude_ai_connectors IS NULL OR claude_ai_connectors IN ('off','champions','personal'))";

export const BEE_CLAUDE_CONNECTOR_GRANTS_SQL = `
CREATE TABLE IF NOT EXISTS bee_claude_connector_grants (
  bee_id      TEXT PRIMARY KEY REFERENCES bees(id) ON DELETE CASCADE,
  grant_json  TEXT NOT NULL,
  attested_at INTEGER NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS bee_claude_connector_staged_grants (
  handoff_id  TEXT PRIMARY KEY REFERENCES bee_handoffs(id) ON DELETE CASCADE,
  bee_id      TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
  grant_json  TEXT
) STRICT;
CREATE TABLE IF NOT EXISTS account_login_identities (
  account     TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  fingerprint TEXT,
  revision    TEXT,
  login_at    INTEGER
) STRICT;
`;

export const IDEMPOTENCY_INDEX_SQL = `
CREATE UNIQUE INDEX IF NOT EXISTS commands_idempotency_key
  ON commands(idempotency_key) WHERE idempotency_key IS NOT NULL;
`;

/** v25: durable fork/compact/start operations. Rows outlive source deletion for deduplication. */
export const THREAD_OPERATIONS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS thread_operations (
  id TEXT PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  successor_bee_id TEXT NOT NULL UNIQUE,
  phase TEXT NOT NULL CHECK (phase IN ('copying','compacting','starting','ready','failed')),
  row_json TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS thread_operations_phase ON thread_operations(phase);
`;

export const PHONE_PROVENANCE_SQL = `
CREATE TABLE IF NOT EXISTS phone_admission_bindings (
  key TEXT PRIMARY KEY, verb TEXT NOT NULL, lane TEXT NOT NULL, request_digest TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS phone_spawn_origins (
  bee_id TEXT PRIMARY KEY REFERENCES bees(id) ON DELETE CASCADE, origin_json TEXT NOT NULL
) STRICT;
CREATE TABLE IF NOT EXISTS phone_inputs (
  message_id INTEGER PRIMARY KEY, admission_id TEXT NOT NULL UNIQUE, input_json TEXT NOT NULL,
  FOREIGN KEY(message_id) REFERENCES mail_history_enqueues(message_id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
) STRICT;
`;

export const QUOTA_RECOVERIES_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS quota_recoveries (
  id TEXT PRIMARY KEY,
  bee_id TEXT NOT NULL REFERENCES bees(id) ON DELETE CASCADE,
  state TEXT NOT NULL CHECK (state IN ('waiting','rotating','resumed','cancelled')),
  payload TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS quota_recoveries_by_bee ON quota_recoveries(bee_id, id);
CREATE INDEX IF NOT EXISTS quota_recoveries_proactive_account ON quota_recoveries(json_extract(payload, '$.sourceAccount'), json_extract(payload, '$.createdAt')) WHERE json_type(payload, '$.admission') = 'object';
CREATE INDEX IF NOT EXISTS quota_recoveries_live ON quota_recoveries(bee_id) WHERE state IN ('waiting','rotating');
`;
