import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";

export interface TreeProcess {
  pid: number;
  ppid: number;
  start: string;
  args: string;
  zombie: boolean;
}

export interface WorkChild {
  pid: number;
  command: string;
}

const COMMAND_MAX_CHARS = 200;

function linuxProcess(pid: number): TreeProcess | null {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const close = stat.lastIndexOf(")");
    const comm = stat.slice(stat.indexOf("(") + 1, close);
    const fields = stat.slice(close + 2).split(" ");
    const cmdline = readFileSync(`/proc/${pid}/cmdline`, "utf8").split("\0").filter(Boolean).join(" ");
    return { pid, ppid: Number(fields[1]), start: fields[19] ?? "", args: cmdline || `[${comm}]`, zombie: fields[0] === "Z" };
  } catch {
    return null;
  }
}

function linuxTable(): TreeProcess[] | null {
  let names: string[];
  try { names = readdirSync("/proc"); } catch { return null; }
  const table: TreeProcess[] = [];
  for (const name of names) {
    if (!/^\d+$/.test(name)) continue;
    const row = linuxProcess(Number(name));
    if (row) table.push(row);
  }
  return table;
}

function darwinTable(): TreeProcess[] | null {
  const result = spawnSync("/bin/ps", ["-axww", "-o", "pid=,ppid=,stat=,lstart=,args="], { encoding: "utf8", timeout: 5_000, maxBuffer: 32 * 1024 * 1024 });
  if (result.status !== 0 || typeof result.stdout !== "string") return null;
  const table: TreeProcess[] = [];
  for (const line of result.stdout.split("\n")) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(\S+\s+\S+\s+\d+\s+[\d:]+\s+\d+)\s+(.*)$/.exec(line);
    if (!match) continue;
    table.push({ pid: Number(match[1]), ppid: Number(match[2]), start: match[4]!, args: match[5]!, zombie: match[3]!.startsWith("Z") });
  }
  return table;
}

export function readProcessTable(platform: NodeJS.Platform = process.platform): TreeProcess[] | null {
  if (platform === "linux") return linuxTable();
  if (platform === "darwin") return darwinTable();
  return null;
}

export function descendantsOf(table: readonly TreeProcess[], rootPid: number): TreeProcess[] {
  const children = new Map<number, TreeProcess[]>();
  for (const row of table) {
    if (row.pid === row.ppid) continue;
    const list = children.get(row.ppid) ?? [];
    list.push(row);
    children.set(row.ppid, list);
  }
  const found: TreeProcess[] = [];
  const queue = [...(children.get(rootPid) ?? [])];
  const seen = new Set<number>([rootPid]);
  while (queue.length > 0) {
    const row = queue.shift()!;
    if (seen.has(row.pid)) continue;
    seen.add(row.pid);
    found.push(row);
    queue.push(...(children.get(row.pid) ?? []));
  }
  return found;
}

export const processKey = (row: Pick<TreeProcess, "pid" | "start">): string => `${row.pid}:${row.start}`;

function basename(token: string): string {
  const slash = token.lastIndexOf("/");
  return slash < 0 ? token : token.slice(slash + 1);
}

export function matchesHelperCommand(args: string, helper: readonly string[]): boolean {
  const [command, ...rest] = helper;
  if (!command) return false;
  const tokens = args.split(/\s+/).filter(Boolean);
  if (!tokens.some((token) => basename(token) === basename(command))) return false;
  return rest.every((arg) => args.includes(arg));
}

export function workChildren(
  descendants: readonly TreeProcess[],
  baseline: ReadonlySet<string>,
  helpers: readonly (readonly string[])[],
): WorkChild[] {
  const byPid = new Map(descendants.map((row) => [row.pid, row]));
  const helperRoots = new Set(descendants.filter((row) => helpers.some((helper) => matchesHelperCommand(row.args, helper))).map((row) => row.pid));
  const underHelper = (row: TreeProcess): boolean => {
    for (let at: TreeProcess | undefined = row; at; at = byPid.get(at.ppid)) if (helperRoots.has(at.pid)) return true;
    return false;
  };
  return descendants
    .filter((row) => !row.zombie && !baseline.has(processKey(row)) && !underHelper(row))
    .map((row) => ({ pid: row.pid, command: row.args.slice(0, COMMAND_MAX_CHARS) }));
}
