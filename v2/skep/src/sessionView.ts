import { bold, cyan, dim, inverse, yellow } from "../../cli/src/style.ts";
import type { Frame } from "./term.ts";
import { wrapText } from "./transcriptView.ts";

export function fitHint(parts: readonly string[], width: number): string {
  let out = "";
  for (const part of parts) {
    const next = out === "" ? part : `${out} · ${part}`;
    if (next.length > width) break;
    out = next;
  }
  return out;
}

export interface SessionChrome {
  title: string;
  state: string;
  banners: string[];
  strips: string[];
  composer: string[];
  composerCursor: { row: number; col: number } | null;
  hint: string;
}

export interface TranscriptWindow {
  lines: readonly string[];
  scroll: number;
  more: "older" | "start" | "none";
}

export function sessionFrame(chrome: SessionChrome, body: TranscriptWindow, rows: number, columns = 80): Frame {
  const top = [`${bold(chrome.title)}  ${chrome.state}`, ...chrome.banners.flatMap((banner) => wrapText(banner, columns).map((line) => yellow(line)))];
  const bottom = [...chrome.strips, dim("─".repeat(3)), ...chrome.composer, dim(chrome.hint)];
  const room = Math.max(1, rows - top.length - bottom.length);
  const end = Math.max(0, body.lines.length - body.scroll);
  const start = Math.max(0, end - room);
  const visible = body.lines.slice(start, end);
  const lines = [...top];
  if (start === 0 && visible.length < room) {
    lines.push(dim(body.more === "older" ? "  ↑ PgUp for earlier history" : body.more === "start" ? "  — start of this session —" : ""));
    for (let pad = visible.length + 1; pad < room; pad += 1) lines.push("");
  } else if (start === 0) {
    visible[0] = dim(body.more === "older" ? "  ↑ PgUp for earlier history" : "  — start of this session —");
  }
  lines.push(...visible);
  if (body.scroll > 0) lines[lines.length - 1] = inverse(` ${body.scroll} lines below · End to follow `);
  const composerRow = lines.length + chrome.strips.length + 1;
  lines.push(...bottom);
  return { lines, cursor: chrome.composerCursor ? { row: composerRow + chrome.composerCursor.row, col: chrome.composerCursor.col } : null };
}

export function stateWord(view: { working: boolean; waitingForYou: boolean; blocked: boolean; flags: readonly string[] }, asked: boolean): string {
  if (asked) return yellow("asked you a question");
  if (view.flags.length > 0 && view.blocked) return yellow(view.flags.join(", ").replaceAll("_", " "));
  if (view.working) return cyan("working");
  if (view.waitingForYou) return cyan("your turn");
  return dim("quiet");
}
