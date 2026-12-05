import { readdirSync } from "node:fs";
import { isAbsolute, join } from "node:path";

export const PATH_CACHE_MS = 2000;
const SKIP = new Set([".git", "node_modules"]);

export class PathIndex {
  private readonly cache = new Map<string, { at: number; entries: { name: string; dir: boolean }[] }>();

  list(cwd: string | null, partial: string, now = Date.now()): { name: string; dir: boolean }[] {
    if (!cwd || partial.includes("..") || isAbsolute(partial) || partial.startsWith("~")) return [];
    const cut = partial.lastIndexOf("/");
    const folder = join(cwd, partial.slice(0, cut + 1));
    const base = partial.slice(cut + 1).toLowerCase();
    let hit = this.cache.get(folder);
    if (!hit || now - hit.at > PATH_CACHE_MS) {
      let entries: { name: string; dir: boolean }[] = [];
      try {
        entries = readdirSync(folder, { withFileTypes: true }).map((entry) => ({ name: entry.name, dir: entry.isDirectory() }));
      } catch {
        entries = [];
      }
      entries.sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name));
      hit = { at: now, entries };
      this.cache.set(folder, hit);
    }
    const shown = hit.entries.filter((entry) => (base.startsWith(".") || !entry.name.startsWith(".")) && (base.length > 0 || !SKIP.has(entry.name)));
    const starts = shown.filter((entry) => entry.name.toLowerCase().startsWith(base));
    const inside = base.length > 0 ? shown.filter((entry) => !entry.name.toLowerCase().startsWith(base) && entry.name.toLowerCase().includes(base)) : [];
    return [...starts, ...inside];
  }
}
