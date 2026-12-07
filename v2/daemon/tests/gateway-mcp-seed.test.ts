import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { seedGatewayMcp, type GatewayMcpGateway } from "../src/gatewayMcpSeed.ts";

const shim: GatewayMcpGateway = { name: "apiary", shim: { command: "/opt/apiary-mcp", args: [] }, env: {} };

const unstampedHomes = [
  {
    harness: "claude",
    file: ".claude.json",
    seeded: `${JSON.stringify({ numStartups: 7, mcpServers: { apiary: { command: "/opt/apiary-mcp", args: [] }, mine: { command: "/opt/mine", args: ["mcp"] } } }, null, 2)}\n`,
    gatewayEntry: /apiary-mcp/,
    userEntry: /\/opt\/mine/,
  },
  {
    harness: "grok",
    file: "config.toml",
    seeded: 'model = "fixture"\n\n[mcp_servers.apiary]\ncommand = "/opt/apiary-mcp"\nargs = []\n[mcp_servers.mine]\ncommand = "/opt/mine"\nargs = ["mcp"]\n',
    gatewayEntry: /apiary-mcp/,
    userEntry: /\[mcp_servers\.mine\]/,
  },
  {
    harness: "opencode",
    file: "opencode.json",
    seeded: `${JSON.stringify({ mcp: {
      apiary: { type: "local", command: ["/opt/apiary-mcp"], enabled: true, environment: { HIVE_BEE: "{env:HIVE_BEE}", HIVE_BEE_ID: "{env:HIVE_BEE_ID}" } },
      mine: { type: "local", command: ["/opt/mine", "mcp"], enabled: true },
    } }, null, 2)}\n`,
    gatewayEntry: /apiary-mcp/,
    userEntry: /\/opt\/mine/,
  },
];

for (const { harness, file, seeded, gatewayEntry, userEntry } of unstampedHomes) {
  test(`${harness}: a gateway entry already on disk without a stamp is adopted and retired with its gateway`, async () => {
    const home = await mkdtemp(join(tmpdir(), "hb-gateway-seed-"));
    try {
      await writeFile(join(home, file), seeded);

      const adopted = await seedGatewayMcp(home, harness, { gateways: [shim] });
      assert.deepEqual(adopted, { status: "seeded", written: [".hive-gateways.json"] });
      assert.equal(await readFile(join(home, file), "utf8"), seeded);
      const stamp = JSON.parse(await readFile(join(home, ".hive-gateways.json"), "utf8")) as { files: Record<string, Record<string, unknown>> };
      assert.deepEqual(Object.keys(stamp.files[file]!), ["apiary"]);
      assert.deepEqual((await seedGatewayMcp(home, harness, { gateways: [shim] })).written, []);

      const retired = await seedGatewayMcp(home, harness, { gateways: [] });
      assert.deepEqual(retired, { status: "seeded", written: [file, ".hive-gateways.json"] });
      const after = await readFile(join(home, file), "utf8");
      assert.doesNotMatch(after, gatewayEntry);
      assert.match(after, userEntry);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  });
}
