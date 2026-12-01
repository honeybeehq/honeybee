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

export function agyMcpSchemaFilterMain(sanitize: (schema: unknown) => unknown): void {
  const { spawn } = require("node:child_process") as typeof import("node:child_process");
  const [command, ...args] = process.argv.slice(1);
  if (!command) {
    process.stderr.write("agy MCP schema filter: no server command\n");
    process.exit(2);
  }
  const marker = Buffer.from("\"inputSchema\"");
  const child = spawn(command, args, { stdio: ["inherit", "pipe", "inherit"] });
  let pending: Buffer[] = [];
  let pendingHasMarker = false;
  const rewrite = (line: Buffer): Buffer => {
    if (!line.includes(marker)) return line;
    try {
      const message = JSON.parse(line.toString("utf8"));
      const tools = message?.result?.tools;
      if (!Array.isArray(tools)) return line;
      for (const tool of tools) if (tool && typeof tool === "object" && "inputSchema" in tool) tool.inputSchema = sanitize(tool.inputSchema);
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

export const AGY_MCP_SCHEMA_FILTER_SCRIPT = `(${agyMcpSchemaFilterMain.toString()})(${sanitizeGeminiToolSchema.toString()})`;

export function agyMcpServer(server: GrokMcpServerStdio, nodePath: string = process.execPath): GrokMcpServerStdio {
  const env = server.env.map((entry) => ({ ...entry }));
  if (process.versions.electron && !env.some((entry) => entry.name === "ELECTRON_RUN_AS_NODE")) env.push({ name: "ELECTRON_RUN_AS_NODE", value: "1" });
  return { name: server.name, command: nodePath, args: ["-e", AGY_MCP_SCHEMA_FILTER_SCRIPT, "--", server.command, ...server.args], env };
}
