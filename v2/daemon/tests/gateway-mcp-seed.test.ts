import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { gatewaysForLaunch, seedGatewayMcp, type GatewayMcpGateway } from "../src/gatewayMcpSeed.ts";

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

const legacyApiary: GatewayMcpGateway = {
  name: "apiary",
  shim: { command: "/opt/node", args: ["/opt/apiaryd.mjs", "gateway-shim"] },
  env: {},
  envVars: ["APIARY_GATEWAY_URL", "APIARY_SESSION_ID", "APIARY_AGENT_TOKEN"],
};
const foundation: GatewayMcpGateway = { name: "foundation", shim: { command: "/opt/foundation", args: ["mcp"] }, env: {} };
const kernel: GatewayMcpGateway = { name: "apiary-http", url: "http://127.0.0.1:7413/mcp" };

test("a stdio gateway that needs per-bee env is offered only to a launch that supplies it", () => {
  const all = [legacyApiary, foundation, kernel];
  assert.deepEqual(gatewaysForLaunch(all, {}).map((gateway) => gateway.name), ["foundation", "apiary-http"]);
  assert.deepEqual(gatewaysForLaunch(all, { APIARY_GATEWAY_URL: "" }).map((gateway) => gateway.name), ["foundation", "apiary-http"]);
  assert.deepEqual(gatewaysForLaunch(all, { APIARY_GATEWAY_URL: "http://gw" }).map((gateway) => gateway.name), ["apiary", "foundation", "apiary-http"]);
});

test("claude: a stamped apiary shim whose bee env is gone is retired from the home on the next launch", async () => {
  const home = await mkdtemp(join(tmpdir(), "hb-gateway-seed-"));
  try {
    await writeFile(join(home, ".claude.json"), `${JSON.stringify({ numStartups: 3, mcpServers: { mine: { command: "/opt/mine", args: [] } } }, null, 2)}\n`);
    await seedGatewayMcp(home, "claude", { gateways: [legacyApiary, foundation] });
    assert.deepEqual(Object.keys(JSON.parse(await readFile(join(home, ".claude.json"), "utf8")).mcpServers).sort(), ["apiary", "foundation", "mine"]);

    const launch = await seedGatewayMcp(home, "claude", { gateways: gatewaysForLaunch([legacyApiary, foundation], { APIARY_MCP_URL: "http://kernel" }) });
    assert.deepEqual(launch, { status: "seeded", written: [".claude.json", ".hive-gateways.json"] });
    const config = JSON.parse(await readFile(join(home, ".claude.json"), "utf8")) as { numStartups: number; mcpServers: Record<string, unknown> };
    assert.deepEqual(Object.keys(config.mcpServers).sort(), ["foundation", "mine"]);
    assert.equal(config.numStartups, 3);
    const stamp = JSON.parse(await readFile(join(home, ".hive-gateways.json"), "utf8")) as { files: Record<string, Record<string, unknown>> };
    assert.deepEqual(Object.keys(stamp.files[".claude.json"]!), ["foundation"]);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
