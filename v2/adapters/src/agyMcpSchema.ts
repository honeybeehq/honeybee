import type { GrokMcpServerStdio } from "./grok.ts";

export function sanitizeGeminiToolSchema(input: unknown): Record<string, unknown> {
  const KEPT_KEYS = ["type", "format", "title", "description", "nullable", "default", "items", "minItems", "maxItems", "enum", "properties", "propertyOrdering", "required", "minProperties", "maxProperties", "minimum", "maximum", "minLength", "maxLength", "pattern", "example", "anyOf"];
  const FORMATS = new Set(["float", "double", "int32", "int64", "email", "byte", "date", "date-time", "password", "enum"]);
  const TYPES = new Set(["string", "number", "integer", "boolean", "array", "object", "null"]);
  const NUMERIC_KEYS = new Set(["minItems", "maxItems", "minProperties", "maxProperties", "minimum", "maximum", "minLength", "maxLength"]);
  const MAX_DEPTH = 24;
  const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
  const root = isObject(input) ? input : {};
  const definitions: Record<string, unknown> = { ...(isObject(root.definitions) ? root.definitions : {}), ...(isObject(root.$defs) ? root.$defs : {}) };

  const definitionName = (ref: string): string | null => {
    const match = /^#\/(?:\$defs|definitions)\/(.+)$/u.exec(ref);
    return match ? match[1]!.replace(/~1/gu, "/").replace(/~0/gu, "~") : null;
  };

  const placeholder = (node: Record<string, unknown>): Record<string, unknown> =>
    typeof node.description === "string" ? { type: "object", description: node.description } : { type: "object" };

  const mergeAll = (parts: Record<string, unknown>[]): Record<string, unknown> => {
    const merged: Record<string, unknown> = {};
    const properties: Record<string, unknown> = {};
    const required = new Set<string>();
    for (const part of parts) {
      if (isObject(part.properties)) Object.assign(properties, part.properties);
      if (Array.isArray(part.required)) for (const name of part.required) if (typeof name === "string") required.add(name);
      for (const [key, value] of Object.entries(part)) if (key !== "properties" && key !== "required" && !(key in merged)) merged[key] = value;
    }
    if (Object.keys(properties).length > 0) merged.properties = properties;
    if (required.size > 0) merged.required = [...required];
    return merged;
  };

  const clean = (value: unknown, seen: readonly string[], depth: number): Record<string, unknown> => {
    if (!isObject(value)) return {};
    if (depth > MAX_DEPTH) return placeholder(value);
    let node: Record<string, unknown> = value;
    if (typeof node.$ref === "string") {
      const name = definitionName(node.$ref);
      const target = name === null ? undefined : definitions[name];
      if (name === null || !isObject(target) || seen.includes(name)) return placeholder(isObject(target) ? { ...target, ...node } : node);
      const { $ref: _ref, ...siblings } = node;
      return clean({ ...target, ...siblings }, [...seen, name], depth + 1);
    }
    if (Array.isArray(node.allOf)) {
      const { allOf, ...rest } = node;
      const parts = (allOf as unknown[]).map((part) => clean(part, seen, depth + 1));
      node = mergeAll([rest, ...parts]);
    }
    const alternatives = [...(Array.isArray(node.anyOf) ? node.anyOf : []), ...(Array.isArray(node.oneOf) ? node.oneOf : [])];
    const out: Record<string, unknown> = {};
    if (alternatives.length > 0) {
      const cleaned = alternatives.map((part) => clean(part, seen, depth + 1)).filter((part) => Object.keys(part).length > 0);
      if (cleaned.length > 0) out.anyOf = cleaned;
    }
    if (node.const !== undefined && node.enum === undefined) node = { ...node, enum: [node.const] };
    const rawTypes = Array.isArray(node.type) ? node.type : node.type === undefined ? [] : [node.type];
    const types = rawTypes.filter((type): type is string => typeof type === "string").map((type) => type.toLowerCase()).filter((type) => TYPES.has(type));
    const nonNull = types.filter((type) => type !== "null");
    if (types.includes("null") && nonNull.length > 0) out.nullable = true;
    if (nonNull.length === 1) out.type = nonNull[0];
    else if (nonNull.length === 0 && types.length > 0) out.type = "null";
    else if (nonNull.length > 1 && out.anyOf === undefined) out.anyOf = nonNull.map((type) => type === "array" ? { type, items: {} } : { type });
    for (const key of KEPT_KEYS) {
      const field = node[key];
      if (field === undefined || key === "type" || key === "anyOf") continue;
      if (key === "properties") {
        if (!isObject(field)) continue;
        out.properties = Object.fromEntries(Object.entries(field).map(([name, schema]) => [name, clean(schema, seen, depth + 1)]));
      } else if (key === "items") {
        const first = Array.isArray(field) ? field[0] : field;
        out.items = clean(first, seen, depth + 1);
      } else if (key === "enum") {
        if (Array.isArray(field) && field.length > 0 && field.every((entry) => typeof entry === "string")) out.enum = [...field];
      } else if (key === "required" || key === "propertyOrdering") {
        if (Array.isArray(field)) out[key] = field.filter((name) => typeof name === "string");
      } else if (key === "format") {
        if (typeof field === "string" && FORMATS.has(field)) out.format = field;
      } else if (key === "nullable") {
        if (typeof field === "boolean") out.nullable = out.nullable === true || field;
      } else if (NUMERIC_KEYS.has(key)) {
        if (typeof field === "number" && Number.isFinite(field)) out[key] = field;
      } else if (key === "title" || key === "description" || key === "pattern") {
        if (typeof field === "string") out[key] = field;
      } else {
        out[key] = field;
      }
    }
    if (out.type === undefined && out.anyOf === undefined && isObject(out.properties)) out.type = "object";
    if (out.type === undefined && out.anyOf === undefined && out.items !== undefined) out.type = "array";
    if (out.type === "array" && out.items === undefined) out.items = {};
    const names = isObject(out.properties) ? Object.keys(out.properties) : [];
    for (const key of ["required", "propertyOrdering"]) {
      if (!Array.isArray(out[key])) continue;
      const kept = (out[key] as string[]).filter((name) => names.includes(name));
      if (kept.length > 0) out[key] = kept;
      else delete out[key];
    }
    return out;
  };

  const top = clean(root, [], 0);
  if (top.type === undefined && top.anyOf === undefined) top.type = "object";
  return top;
}

export const AGY_DIRECT_MARK = "honeybee/direct";
export const AGY_MARKED_DIRECT_BYTES = 11_000;
export const AGY_UNMARKED_DIRECT_BYTES = 1_500;

export interface AgyToolExposure {
  list(tools: unknown[]): unknown[];
  answer(name: unknown, input: unknown): { local: string; failed: boolean } | { forward: { name: string; arguments: unknown } } | null;
}

export function agyToolExposure(mark: string, markedBytes: number, unmarkedBytes: number): AgyToolExposure {
  type Tool = Record<string, unknown> & { name: string };
  const SEARCH = "tool_search";
  const CALL = "tool_call";
  const ANSWER_BYTES = 8_000;
  const MATCHES = 10;
  const NAMES_BYTES = 900;
  let known: Tool[] = [];
  let proxied: Tool[] = [];
  const isTool = (value: unknown): value is Tool => typeof value === "object" && value !== null && typeof (value as { name?: unknown }).name === "string";
  const size = (tool: Tool): number => Buffer.byteLength(JSON.stringify({ name: tool.name, description: tool.description ?? "", parameters: tool.inputSchema }));
  const marked = (tool: Tool): boolean => typeof tool._meta === "object" && tool._meta !== null && (tool._meta as Record<string, unknown>)[mark] === true;
  const unmarked = (tool: Tool): Tool => {
    if (typeof tool._meta !== "object" || tool._meta === null || !(mark in (tool._meta as Record<string, unknown>))) return tool;
    const rest = Object.fromEntries(Object.entries(tool._meta as Record<string, unknown>).filter(([key]) => key !== mark));
    const bare = Object.fromEntries(Object.entries(tool).filter(([key]) => key !== "_meta"));
    return (Object.keys(rest).length > 0 ? Object.assign(bare, { _meta: rest }) : bare) as Tool;
  };
  const resolve = (given: string): string => {
    if (known.some((tool) => tool.name === given)) return given;
    const suffix = known.filter((tool) => given.endsWith(`_${tool.name}`)).sort((a, b) => b.name.length - a.name.length)[0];
    return suffix ? suffix.name : given;
  };
  const search = (query: unknown): string => {
    const terms = String(query ?? "").toLowerCase().split(/[^a-z0-9_]+/u).filter(Boolean);
    const ranked = proxied.map((tool) => {
      const name = tool.name.toLowerCase();
      const text = String(tool.description ?? "").toLowerCase();
      let score = 0;
      for (const term of terms) score += name === term ? 20 : name.includes(term) ? 5 : text.includes(term) ? 1 : 0;
      return { tool, score };
    }).filter((row) => terms.length === 0 || row.score > 0).sort((a, b) => b.score - a.score || a.tool.name.localeCompare(b.tool.name));
    const use = `Call ${CALL} with {"name": "<tool name>", "arguments": {...}} to run one.`;
    const matches: unknown[] = [];
    const answerOf = (rest: string[]): string => JSON.stringify({ matches, ...(rest.length > 0 ? { more: rest } : {}), use });
    for (const { tool } of ranked.slice(0, MATCHES)) {
      const whole = { name: tool.name, description: tool.description ?? "", inputSchema: tool.inputSchema };
      const brief = { name: tool.name, description: tool.description ?? "", inputSchema: "left out for size: search for this tool by its exact name" };
      matches.push(whole);
      if (Buffer.byteLength(answerOf([])) <= ANSWER_BYTES) continue;
      matches.pop();
      matches.push(brief);
      if (Buffer.byteLength(answerOf([])) <= ANSWER_BYTES) continue;
      matches.pop();
      break;
    }
    const rest = ranked.slice(matches.length).map((row) => row.tool.name);
    while (rest.length > 0 && Buffer.byteLength(answerOf(rest)) > ANSWER_BYTES) rest.pop();
    return answerOf(rest);
  };
  return {
    list(raw: unknown[]): unknown[] {
      if (!raw.every(isTool)) return raw;
      const chosen = raw.filter(marked).map((tool) => tool.name);
      known = raw.map(unmarked);
      const total = known.reduce((sum, tool) => sum + size(tool), 0);
      proxied = [];
      if (chosen.length === 0 && total <= unmarkedBytes) return known;
      const order = chosen.length > 0 ? chosen : [...known].sort((a, b) => size(a) - size(b)).map((tool) => tool.name);
      const ceiling = chosen.length > 0 ? markedBytes : unmarkedBytes;
      const direct = new Set<string>();
      let used = 0;
      for (const name of order) {
        const tool = known.find((entry) => entry.name === name)!;
        if (used + size(tool) > ceiling) {
          if (chosen.length > 0) continue;
          break;
        }
        direct.add(name);
        used += size(tool);
      }
      proxied = known.filter((tool) => !direct.has(tool.name));
      if (proxied.length === 0) return known;
      const names: string[] = [];
      for (const tool of proxied) {
        if (Buffer.byteLength([...names, tool.name].join(", ")) > NAMES_BYTES) break;
        names.push(tool.name);
      }
      const others = proxied.length - names.length;
      return [
        ...known.filter((tool) => direct.has(tool.name)),
        { name: SEARCH, description: `Find this server's other ${proxied.length} tools, which are not listed directly: ${names.join(", ")}${others > 0 ? ` and ${others} more` : ""}. Answers the best matches for query (words from a tool's name or purpose; an exact name gives that tool) with each one's description and input schema. Run a found tool with ${CALL}.`, inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] } },
        { name: CALL, description: `Run one of this server's tools that ${SEARCH} finds, by name, with the arguments its input schema asks for. The answer is the tool's own, exactly as if it had been called directly.`, inputSchema: { type: "object", properties: { name: { type: "string" }, arguments: { type: "object" } }, required: ["name"] } },
      ];
    },
    answer(name: unknown, input: unknown) {
      if (proxied.length === 0 || (name !== SEARCH && name !== CALL)) return null;
      const given = typeof input === "object" && input !== null ? input as Record<string, unknown> : {};
      if (name === SEARCH) return { local: search(given.query), failed: false };
      if (typeof given.name !== "string" || given.name.length === 0) return { local: `${CALL} needs "name", the tool to run; ${SEARCH} lists them.`, failed: true };
      return { forward: { name: resolve(given.name), arguments: given.arguments ?? {} } };
    },
  };
}

export function agyMcpSchemaFilterMain(sanitize: (schema: unknown) => unknown, spawn: typeof import("node:child_process").spawn, exposure: AgyToolExposure = { list: (tools) => tools, answer: () => null }): void {
  const [command, ...args] = process.argv.slice(1);
  if (!command) {
    process.stderr.write("agy MCP schema filter: no server command\n");
    process.exit(2);
  }
  const marker = Buffer.from("\"inputSchema\"");
  const callMarker = Buffer.from("\"tools/call\"");
  const child = spawn(command, args, { stdio: ["pipe", "pipe", "inherit"] });
  let pending: Buffer[] = [];
  let pendingHasMarker = false;
  const rewrite = (line: Buffer): Buffer => {
    if (!line.includes(marker)) return line;
    try {
      const message = JSON.parse(line.toString("utf8"));
      const tools = message?.result?.tools;
      if (!Array.isArray(tools)) return line;
      for (const tool of tools) if (tool && typeof tool === "object" && "inputSchema" in tool) tool.inputSchema = sanitize(tool.inputSchema);
      message.result.tools = exposure.list(tools);
      return Buffer.from(`${JSON.stringify(message)}\n`);
    } catch {
      return line;
    }
  };
  const write = (data: Buffer): void => {
    if (!process.stdout.write(data)) {
      child.stdout!.pause();
      process.stdout.once("drain", () => child.stdout!.resume());
    }
  };
  const inbound = (line: Buffer): Buffer | null => {
    if (!line.includes(callMarker)) return line;
    try {
      const message = JSON.parse(line.toString("utf8"));
      if (message?.method !== "tools/call" || message.id === undefined || message.id === null) return line;
      const answer = exposure.answer(message.params?.name, message.params?.arguments);
      if (answer === null) return line;
      if ("forward" in answer) return Buffer.from(`${JSON.stringify({ ...message, params: { ...message.params, ...answer.forward } })}\n`);
      write(Buffer.from(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text", text: answer.local }], ...(answer.failed ? { isError: true } : {}) } })}\n`));
      return null;
    } catch {
      return line;
    }
  };
  let incoming: Buffer = Buffer.alloc(0);
  child.stdin!.on("error", () => undefined);
  process.stdin.on("data", (chunk: Buffer) => {
    incoming = incoming.length === 0 ? chunk : Buffer.concat([incoming, chunk]);
    let end: number;
    while ((end = incoming.indexOf(10)) >= 0) {
      const out = inbound(incoming.subarray(0, end + 1));
      incoming = incoming.subarray(end + 1);
      if (out !== null) child.stdin!.write(out);
    }
  });
  process.stdin.on("end", () => {
    if (incoming.length > 0) child.stdin!.write(incoming);
    child.stdin!.end();
  });
  child.stdout!.on("data", (chunk: Buffer) => {
    const last = chunk.lastIndexOf(10);
    if (pending.length === 0 && last === chunk.length - 1 && !chunk.includes(marker)) {
      write(chunk);
      return;
    }
    if (last === -1) {
      pending.push(chunk);
      pendingHasMarker ||= chunk.includes(marker);
      return;
    }
    const head = Buffer.concat([...pending, chunk.subarray(0, last + 1)]);
    const tail = chunk.subarray(last + 1);
    pending = tail.length > 0 ? [tail] : [];
    pendingHasMarker = tail.includes(marker);
    if (!head.includes(marker)) {
      write(head);
      return;
    }
    let start = 0;
    const parts: Buffer[] = [];
    while (start < head.length) {
      const end = head.indexOf(10, start);
      const line = head.subarray(start, end + 1);
      parts.push(rewrite(line));
      start = end + 1;
    }
    write(Buffer.concat(parts));
  });
  child.stdout!.on("end", () => {
    if (pending.length > 0) write(pendingHasMarker ? rewrite(Buffer.concat(pending)) : Buffer.concat(pending));
    pending = [];
  });
  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) process.on(signal, () => child.kill(signal));
  child.on("error", (error: Error) => {
    process.stderr.write(`agy MCP schema filter: ${error.message}\n`);
    process.exit(127);
  });
  child.on("exit", (code: number | null, signal: string | null) => {
    const finish = () => process.exit(code ?? (signal ? 128 + (({ SIGHUP: 1, SIGINT: 2, SIGKILL: 9, SIGTERM: 15 } as Record<string, number>)[signal] ?? 1) : 1));
    if (child.stdout!.readableEnded) finish();
    else child.stdout!.once("end", finish);
  });
}

export const AGY_MCP_SCHEMA_FILTER_SCRIPT = `(${agyMcpSchemaFilterMain.toString()})(${sanitizeGeminiToolSchema.toString()}, require("node:child_process").spawn, (${agyToolExposure.toString()})(${JSON.stringify(AGY_DIRECT_MARK)}, ${AGY_MARKED_DIRECT_BYTES}, ${AGY_UNMARKED_DIRECT_BYTES}))`;

export function agyMcpServer(server: GrokMcpServerStdio, nodePath: string = process.execPath): GrokMcpServerStdio {
  const env = server.env.map((entry) => ({ ...entry }));
  if (process.versions.electron && !env.some((entry) => entry.name === "ELECTRON_RUN_AS_NODE")) env.push({ name: "ELECTRON_RUN_AS_NODE", value: "1" });
  return { name: server.name, command: nodePath, args: ["-e", AGY_MCP_SCHEMA_FILTER_SCRIPT, "--", server.command, ...server.args], env };
}

export function agyMcpHttpBridgeMain(sanitize: (schema: unknown) => unknown, readFileSync: typeof import("node:fs").readFileSync, exposure: AgyToolExposure = { list: (tools) => tools, answer: () => null }): void {
  const [configPath, serverName] = process.argv.slice(1);
  const configuredTimeout = Number(process.env.HIVE_AGY_MCP_BRIDGE_TIMEOUT_MS);
  const timeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 600_000;
  const DRAIN_MS = 3_000;
  let secrets: string[] = [];
  const redact = (text: string): string => secrets.reduce((out, secret) => out.split(secret).join("<redacted>"), text);
  const fail = (message: string): never => {
    process.stderr.write(`agy MCP http bridge: ${redact(message)}\n`);
    process.exit(2);
  };
  const isLoopbackHttp = (target: URL): boolean => {
    const loopback = target.hostname === "localhost" || target.hostname === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/u.test(target.hostname);
    return target.protocol === "http:" && loopback && !target.username && !target.password;
  };
  const loadConfig = (): { url: string; headers: Record<string, string> } => {
    if (!configPath || !serverName) throw new Error("usage: <mcp config file> <server name>");
    let text: string;
    try {
      text = readFileSync(configPath, "utf8");
    } catch {
      throw new Error(`cannot read the MCP config file ${configPath}`);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(`the MCP config file ${configPath} is not valid JSON`);
    }
    const entry = (parsed as { mcpServers?: Record<string, Record<string, unknown>> } | null)?.mcpServers?.[serverName];
    if (!entry || typeof entry !== "object" || typeof entry.url !== "string") throw new Error(`no http server ${serverName} in ${configPath}`);
    const expand = (value: string): string => value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/gu, (_whole, name: string) => process.env[name] ?? "");
    const headers: Record<string, string> = {};
    const rawHeaders = entry.headers;
    if (rawHeaders && typeof rawHeaders === "object" && !Array.isArray(rawHeaders)) {
      for (const [name, value] of Object.entries(rawHeaders as Record<string, unknown>)) if (typeof value === "string") headers[name] = expand(value);
    }
    secrets = [...new Set([...secrets, ...Object.values(headers).flatMap((value) => [value, ...value.split(/\s+/u)]).filter((value) => value.length >= 8)])].sort((a, b) => b.length - a.length);
    let target: URL;
    try {
      target = new URL(entry.url);
    } catch {
      throw new Error(`server ${serverName}: the url is not a valid URL`);
    }
    if (!isLoopbackHttp(target)) throw new Error(`server ${serverName}: only loopback http URLs are bridged`);
    return { url: target.href, headers };
  };
  let config: { url: string; headers: Record<string, string> } = { url: "", headers: {} };
  try {
    config = loadConfig();
  } catch (error) {
    fail((error as Error).message);
  }
  let sessionId: string | null = null;
  let protocolVersion: string | null = null;
  let initializeLine: string | null = null;
  let initializedLine: string | null = null;
  let reinitializing: Promise<boolean> | null = null;
  const waiting = new Set<string>();
  const note = (message: unknown): void => {
    const row = message as { result?: { protocolVersion?: unknown } } | null;
    if (row?.result && typeof row.result.protocolVersion === "string") protocolVersion = row.result.protocolVersion;
  };
  const emit = (message: unknown): void => {
    const row = message as { id?: unknown; result?: { tools?: unknown }; error?: unknown } | null;
    if (row?.result && Array.isArray(row.result.tools)) {
      for (const tool of row.result.tools) if (tool && typeof tool === "object" && "inputSchema" in tool) (tool as { inputSchema: unknown }).inputSchema = sanitize((tool as { inputSchema: unknown }).inputSchema);
      row.result.tools = exposure.list(row.result.tools);
    }
    note(message);
    if (row && row.id !== undefined && row.id !== null && ("result" in row || "error" in row)) waiting.delete(JSON.stringify(row.id));
    process.stdout.write(`${JSON.stringify(message)}\n`);
  };
  const answerError = (id: unknown, reason: string): void => {
    if (id === undefined || id === null || !waiting.has(JSON.stringify(id))) return;
    emit({ jsonrpc: "2.0", id, error: { code: -32000, message: `agy MCP http bridge: ${redact(reason)}` } });
  };
  const requestHeaders = (): Record<string, string> => ({
    ...config.headers,
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    ...(sessionId ? { "mcp-session-id": sessionId } : {}),
    ...(protocolVersion ? { "mcp-protocol-version": protocolVersion } : {}),
  });
  const deliverAll = (payload: unknown, onMessage: (message: unknown) => void): void => {
    if (Array.isArray(payload)) for (const message of payload) onMessage(message);
    else onMessage(payload);
  };
  const readEvents = async (body: ReadableStream<Uint8Array>, onMessage: (message: unknown) => void): Promise<void> => {
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const flush = (block: string): void => {
      const data = block.split(/\r?\n/u).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).replace(/^ /u, "")).join("\n");
      if (data.trim().length === 0) return;
      try { deliverAll(JSON.parse(data), onMessage); } catch { process.stderr.write("agy MCP http bridge: an event was not JSON\n"); }
    };
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let match: RegExpExecArray | null;
      while ((match = /\r?\n\r?\n/u.exec(buffer)) !== null) {
        flush(buffer.slice(0, match.index));
        buffer = buffer.slice(match.index + match[0].length);
      }
    }
    flush(buffer);
  };
  const exchange = async (line: string, onMessage: (message: unknown) => void): Promise<{ status: number; unreadable: boolean }> => {
    const response = await fetch(config.url, { method: "POST", headers: requestHeaders(), body: line, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
    const assigned = response.headers.get("mcp-session-id");
    if (assigned) sessionId = assigned;
    if (!response.ok) {
      await response.body?.cancel();
      return { status: response.status, unreadable: false };
    }
    const type = response.headers.get("content-type") ?? "";
    if (type.includes("text/event-stream") && response.body) {
      await readEvents(response.body, onMessage);
      return { status: response.status, unreadable: false };
    }
    const body = await response.text();
    if (body.trim().length === 0) return { status: response.status, unreadable: false };
    try {
      deliverAll(JSON.parse(body), onMessage);
      return { status: response.status, unreadable: false };
    } catch {
      return { status: response.status, unreadable: true };
    }
  };
  const reinitialize = (): Promise<boolean> => {
    reinitializing ??= (async () => {
      if (!initializeLine) return false;
      sessionId = null;
      try {
        const init = await exchange(initializeLine, note);
        if (init.status < 200 || init.status >= 300 || !sessionId) return false;
        if (initializedLine) await exchange(initializedLine, note);
        return true;
      } catch {
        return false;
      }
    })().finally(() => { setTimeout(() => { reinitializing = null; }, 0); });
    return reinitializing;
  };
  const post = async (line: string): Promise<void> => {
    let message: Record<string, unknown> | null = null;
    try { message = JSON.parse(line); } catch { process.stderr.write("agy MCP http bridge: a request from agy was not JSON\n"); return; }
    if (!message || typeof message !== "object") return;
    const id = "id" in message ? message.id : undefined;
    const isRequest = typeof message.method === "string" && id !== undefined && id !== null;
    if (message.method === "initialize") initializeLine = line;
    if (message.method === "notifications/initialized") initializedLine = line;
    if (isRequest) waiting.add(JSON.stringify(id));
    if (isRequest && message.method === "tools/call") {
      const call = message.params as { name?: unknown; arguments?: unknown } | undefined;
      const answer = exposure.answer(call?.name, call?.arguments);
      if (answer !== null && "local" in answer) {
        emit({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: answer.local }], ...(answer.failed ? { isError: true } : {}) } });
        return;
      }
      if (answer !== null) line = JSON.stringify({ ...message, params: { ...call, ...answer.forward } });
    }
    let reinitialized = false;
    let reread = false;
    try {
      for (;;) {
        const hadSession = sessionId !== null;
        const result = await exchange(line, emit);
        if (result.status === 404 && hadSession && message.method !== "initialize") {
          if (!reinitialized) {
            reinitialized = true;
            if (await reinitialize()) continue;
            answerError(id, "the MCP server no longer knows this session (HTTP 404), and starting a new one failed");
            return;
          }
          answerError(id, "the MCP server answered HTTP 404 again after a new session was started");
          return;
        }
        if (result.status === 401) {
          if (!reread) {
            reread = true;
            try {
              config = loadConfig();
            } catch (error) {
              answerError(id, `HTTP 401, and the MCP config file could not be read again: ${(error as Error).message}`);
              return;
            }
            continue;
          }
          answerError(id, "HTTP 401 again after re-reading the MCP config file");
          return;
        }
        if (result.status < 200 || result.status >= 300) answerError(id, `HTTP ${result.status}`);
        else if (result.unreadable) answerError(id, "the server's reply was not JSON");
        else answerError(id, "the server ended its reply without answering this request");
        return;
      }
    } catch (error) {
      const failure = error as { name?: string; cause?: { code?: string } };
      answerError(id, failure.name === "TimeoutError" ? `no answer within ${timeoutMs} ms` : `request failed${failure.cause?.code ? ` (${failure.cause.code})` : ""}`);
    }
  };
  process.on("uncaughtException", (error: Error) => {
    for (const key of [...waiting]) answerError(JSON.parse(key), "the bridge failed");
    process.stderr.write(`agy MCP http bridge: ${redact(error.message)}\n`);
    process.exit(1);
  });
  let pending = "";
  const inflight = new Set<Promise<void>>();
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk: string) => {
    pending += chunk;
    let index;
    while ((index = pending.indexOf("\n")) >= 0) {
      const line = pending.slice(0, index).trim();
      pending = pending.slice(index + 1);
      if (line.length === 0) continue;
      const task = post(line);
      inflight.add(task);
      void task.finally(() => inflight.delete(task));
    }
  });
  process.stdin.on("end", async () => {
    await Promise.race([Promise.allSettled([...inflight]), new Promise((resolve) => setTimeout(resolve, DRAIN_MS))]);
    if (sessionId) await fetch(config.url, { method: "DELETE", headers: requestHeaders(), redirect: "error", signal: AbortSignal.timeout(2_000) }).catch(() => undefined);
    process.exit(0);
  });
}

export const AGY_MCP_HTTP_BRIDGE_SCRIPT = `(${agyMcpHttpBridgeMain.toString()})(${sanitizeGeminiToolSchema.toString()}, require("node:fs").readFileSync, (${agyToolExposure.toString()})(${JSON.stringify(AGY_DIRECT_MARK)}, ${AGY_MARKED_DIRECT_BYTES}, ${AGY_UNMARKED_DIRECT_BYTES}))`;

export function agyLoopbackHttpUrl(value: string): boolean {
  let target: URL;
  try {
    target = new URL(value);
  } catch {
    return false;
  }
  const loopback = target.hostname === "localhost" || target.hostname === "[::1]" || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/u.test(target.hostname);
  return target.protocol === "http:" && loopback && !target.username && !target.password;
}

export interface AgyMcpConfigServers {
  filtered: GrokMcpServerStdio[];
  bridged: GrokMcpServerStdio[];
  refused: Array<{ name: string; reason: string }>;
}

export function agyMcpConfigServers(path: string, text: string, nodePath: string = process.execPath): AgyMcpConfigServers {
  const out: AgyMcpConfigServers = { filtered: [], bridged: [], refused: [] };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    out.refused.push({ name: "*", reason: "unreadable JSON" });
    return out;
  }
  const servers = (parsed as { mcpServers?: unknown } | null)?.mcpServers;
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) return out;
  for (const [name, raw] of Object.entries(servers as Record<string, unknown>)) {
    const entry = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    const type = typeof entry.type === "string" ? entry.type : typeof entry.url === "string" ? "http" : "stdio";
    if (type === "sse") out.refused.push({ name, reason: "sse transport is not supported for agy; use http" });
    else if (type === "http" && typeof entry.url === "string" && !agyLoopbackHttpUrl(entry.url)) out.refused.push({ name, reason: "only loopback http URLs are bridged" });
    else if (type === "http" && typeof entry.url === "string") {
      const env = process.versions.electron ? [{ name: "ELECTRON_RUN_AS_NODE", value: "1" }] : [];
      out.bridged.push({ name, command: nodePath, args: ["-e", AGY_MCP_HTTP_BRIDGE_SCRIPT, "--", path, name], env });
    } else if (type === "stdio" && typeof entry.command === "string" && entry.command.length > 0) {
      const args = Array.isArray(entry.args) ? entry.args.filter((arg): arg is string => typeof arg === "string") : [];
      const envObject = entry.env && typeof entry.env === "object" && !Array.isArray(entry.env) ? entry.env as Record<string, unknown> : {};
      const env = Object.entries(envObject).flatMap(([key, value]) => typeof value === "string" ? [{ name: key, value }] : []);
      out.filtered.push({ name, command: entry.command, args, env });
    } else out.refused.push({ name, reason: `unsupported entry (type ${type})` });
  }
  return out;
}
