export const CLAUDEAI_CONNECTORS_ENV = "ENABLE_CLAUDEAI_MCP_SERVERS";

export function claudeAiConnectorEnv(
  explicitLayers: ReadonlyArray<Readonly<Record<string, string | undefined>> | undefined>,
): Record<string, string> {
  return explicitLayers.some((layer) => layer !== undefined && Object.hasOwn(layer, CLAUDEAI_CONNECTORS_ENV))
    ? {}
    : { [CLAUDEAI_CONNECTORS_ENV]: "false" };
}
