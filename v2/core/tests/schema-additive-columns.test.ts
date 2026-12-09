import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { harness, makeBee } from "./helpers.ts";
import {
  BEE_HANDOFFS_ADDITIVE_COLUMNS,
  BEES_ADDITIVE_COLUMNS,
  CELLS_ADDITIVE_COLUMNS,
  FLAGS_ADDITIVE_COLUMNS,
  MAILBOX_ADDITIVE_COLUMNS,
  MIN_READER_SCHEMA,
  RUNTIMES_ADDITIVE_COLUMNS,
  SCHEMA_VERSION,
  TRANSCRIPT_SEGMENT_CURSOR_ADDITIVE_COLUMNS,
} from "../src/schema.ts";

const ADDITIVE: ReadonlyArray<readonly [table: string, columns: ReadonlyArray<readonly [string, string]>]> = [
  ["bee_handoffs", BEE_HANDOFFS_ADDITIVE_COLUMNS],
  ["bees", BEES_ADDITIVE_COLUMNS],
  ["cells", CELLS_ADDITIVE_COLUMNS],
  ["flags", FLAGS_ADDITIVE_COLUMNS],
  ["mailbox", MAILBOX_ADDITIVE_COLUMNS],
  ["runtimes", RUNTIMES_ADDITIVE_COLUMNS],
  ["transcript_segment_cursors", TRANSCRIPT_SEGMENT_CURSOR_ADDITIVE_COLUMNS],
];

function additiveColumns(): string[] {
  return ADDITIVE.flatMap(([table, columns]) => columns.map(([name]) => `${table}.${name}`)).sort();
}

const V63_COLUMNS = [
  "bees.account", "bees.active_handoff_id", "bees.active_move_id", "bees.args", "bees.auth_control_fence", "bees.cell_id",
  "bees.env", "bees.fork_seed", "bees.forked_from", "bees.handle", "bees.human_ref", "bees.imported_from",
  "bees.issuing_namespace", "bees.kind", "bees.last_human_output_at", "bees.last_message", "bees.last_turn_trigger",
  "bees.parent_external", "bees.parent_id", "bees.placement_version", "bees.provider_session_id", "bees.spawn_failures",
  "bees.token_totals",
  "cells.hold_detail", "cells.hold_reason", "cells.parked_at", "cells.wip_confirmed_at", "cells.wip_pushed_at", "cells.wip_sha",
  "cells.wip_tree", "cells.work_bundle_at", "cells.work_bundle_bytes", "cells.work_bundle_sha",
  "flags.error", "flags.resets_at",
  "mailbox.automation_kind", "mailbox.automation_ref", "mailbox.automation_reference", "mailbox.human_chat", "mailbox.mail_batch_id",
  "mailbox.queue_order", "mailbox.replaces_message_id", "mailbox.sender_kind", "mailbox.urgency",
  "runtimes.boot_evidence", "runtimes.credential_stamp",
  "transcript_segment_cursors.token_tally",
];

const V64_COLUMNS = [...V63_COLUMNS, "runtimes.harness_version"];

const SHIPPED_ADDITIVE_COLUMNS: Readonly<Record<number, readonly string[]>> = {
  63: V63_COLUMNS,
  64: V64_COLUMNS,
  65: [...V64_COLUMNS, "bee_handoffs.seed", "bee_handoffs.wake"],
  66: [...V64_COLUMNS, "bee_handoffs.seed", "bee_handoffs.seed_prompt", "bee_handoffs.to_tags", "bee_handoffs.wake"],
};

function columnsOf(db: DatabaseSync, table: string): Set<string> {
  return new Set((db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as { name: string }[]).map(row => row.name));
}

function meta(db: DatabaseSync, key: string): string | undefined {
  return (db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value: string } | undefined)?.value;
}

function stampAs(path: string, schema: number, drop: readonly string[]): void {
  const db = new DatabaseSync(path);
  try {
    for (const qualified of drop) {
      const [table, column] = qualified.split(".") as [string, string];
      db.exec(`ALTER TABLE ${table} DROP COLUMN ${column}`);
    }
    db.prepare("UPDATE meta SET value = ? WHERE key = 'schema_version'").run(String(schema));
    db.prepare("UPDATE meta SET value = ? WHERE key = 'min_reader_schema'").run("59");
  } finally { db.close(); }
}

test("a schema-63 store without runtimes.harness_version migrates, records agy's version, and stays readable by v63 builds", () => {
  const h = harness();
  let store = h.open();
  try {
    const { bee } = makeBee(store);
    const generation = store.currentRuntime(bee.id)!.generation;
    store.close();
    stampAs(h.path, 63, ["runtimes.harness_version"]);
    const before = new DatabaseSync(h.path);
    assert.equal(columnsOf(before, "runtimes").has("harness_version"), false);
    before.close();

    store = h.open();
    assert.equal(store.recordRuntimeHarnessVersion(bee.id, generation, "1.2.3"), true);
    assert.equal(store.currentRuntime(bee.id)!.harnessVersion, "1.2.3");
    store.close();

    const after = new DatabaseSync(h.path);
    try {
      assert.equal(columnsOf(after, "runtimes").has("harness_version"), true);
      assert.equal(meta(after, "schema_version"), String(SCHEMA_VERSION));
      assert.equal(meta(after, "min_reader_schema"), "59");
      assert.ok(Number(meta(after, "min_reader_schema")) <= 63, "a rollback to a v63 build still opens the store read-write");
    } finally { after.close(); }
    store = h.open();
    assert.equal(store.currentRuntime(bee.id)!.harnessVersion, "1.2.3");
  } finally { store.close(); h.cleanup(); }
});

test("a schema-63 store that already has runtimes.harness_version opens idempotently and keeps its values", () => {
  const h = harness();
  let store = h.open();
  try {
    const { bee } = makeBee(store);
    const generation = store.currentRuntime(bee.id)!.generation;
    assert.equal(store.recordRuntimeHarnessVersion(bee.id, generation, "0.9.0"), true);
    store.close();
    stampAs(h.path, 63, []);

    store = h.open();
    assert.equal(store.currentRuntime(bee.id)!.harnessVersion, "0.9.0");
    assert.equal(store.recordRuntimeHarnessVersion(bee.id, generation, "0.9.0"), false);
    assert.equal(store.recordRuntimeHarnessVersion(bee.id, generation, "1.0.0"), true);
    store.close();
    store = h.open();
    store.close();

    const after = new DatabaseSync(h.path);
    try {
      const runtimeColumns = (after.prepare("SELECT name FROM pragma_table_info('runtimes')").all() as { name: string }[]).map(row => row.name);
      assert.equal(runtimeColumns.filter(name => name === "harness_version").length, 1);
      assert.equal(meta(after, "schema_version"), String(SCHEMA_VERSION));
      assert.equal(meta(after, "min_reader_schema"), "59");
    } finally { after.close(); }
    store = h.open();
    assert.equal(store.currentRuntime(bee.id)!.harnessVersion, "1.0.0");
  } finally { store.close(); h.cleanup(); }
});

test("an additive column cannot ship without a SCHEMA_VERSION bump, and every older shipped store gains the new columns", () => {
  assert.equal(SCHEMA_VERSION, 66);
  assert.equal(MIN_READER_SCHEMA, 59);
  assert.deepEqual(
    additiveColumns(),
    [...(SHIPPED_ADDITIVE_COLUMNS[SCHEMA_VERSION] ?? [])].sort(),
    `the additive columns changed but SCHEMA_VERSION is still ${SCHEMA_VERSION}: stores already stamped v${SCHEMA_VERSION} skip the migration block and never get the new column. Bump SCHEMA_VERSION and record the new set here.`,
  );
  const current = new Set(SHIPPED_ADDITIVE_COLUMNS[SCHEMA_VERSION]);
  for (const [version, shipped] of Object.entries(SHIPPED_ADDITIVE_COLUMNS)) {
    const prior = Number(version);
    if (prior >= SCHEMA_VERSION) continue;
    for (const column of shipped) assert.ok(current.has(column), `${column} shipped at v${prior} and must not disappear without a contract step`);
    const added = [...current].filter(column => !shipped.includes(column));
    if (added.length === 0) continue;
    const h = harness();
    try {
      h.open().close();
      stampAs(h.path, prior, added);
      h.open().close();
      const db = new DatabaseSync(h.path);
      try {
        for (const column of added) {
          const [table, name] = column.split(".") as [string, string];
          assert.ok(columnsOf(db, table).has(name), `a v${prior} store gains ${column}`);
        }
        assert.equal(meta(db, "schema_version"), String(SCHEMA_VERSION));
      } finally { db.close(); }
    } finally { h.cleanup(); }
  }
});
