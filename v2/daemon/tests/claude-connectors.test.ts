import assert from "node:assert/strict";
import { test } from "node:test";
import { CLAUDEAI_CONNECTORS_ENV, claudeAiConnectorEnv } from "../src/claudeConnectors.ts";

test("claude.ai connectors are off unless the agent spec, bee or account env sets ENABLE_CLAUDEAI_MCP_SERVERS", () => {
  assert.equal(CLAUDEAI_CONNECTORS_ENV, "ENABLE_CLAUDEAI_MCP_SERVERS");
  assert.deepEqual(claudeAiConnectorEnv([]), { ENABLE_CLAUDEAI_MCP_SERVERS: "false" });
  assert.deepEqual(claudeAiConnectorEnv([undefined, {}, { CLAUDE_CONFIG_DIR: "/h" }]), { ENABLE_CLAUDEAI_MCP_SERVERS: "false" });
  assert.deepEqual(claudeAiConnectorEnv([{ ENABLE_CLAUDEAI_MCP_SERVERS: "true" }, {}, {}]), {});
  assert.deepEqual(claudeAiConnectorEnv([undefined, { ENABLE_CLAUDEAI_MCP_SERVERS: "1" }, {}]), {});
  assert.deepEqual(claudeAiConnectorEnv([undefined, {}, { ENABLE_CLAUDEAI_MCP_SERVERS: "false" }]), {}, "an explicit false is the caller's own value");
});
