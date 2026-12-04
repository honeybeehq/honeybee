export type NameOf = (beeId: string) => string | null;

export type Card =
  | { kind: "plain"; text: string; folds: Array<{ label: string; text: string }> }
  | { kind: "hive"; label: string; sender: string; at: string | null; urgent: boolean; body: string; raw: string; meta: Record<string, unknown> }
  | { kind: "context"; label: string; text: string }
  | { kind: "interrupted" };

const ENVELOPE = /^\[(Hive [^\]\n]*)\]\n(\{[^\n]*\})\n?\n?([\s\S]*)$/;
const CONTEXT_BLOCK = /<(system-reminder|apiary-[a-z-]+)>([\s\S]*?)<\/\1>\s*/g;
const CONTEXT_LABELS: Readonly<Record<string, string>> = {
  "system-reminder": "system reminder",
  "apiary-session": "Apiary session context",
  "apiary-project-worker": "Apiary worker instructions",
  "apiary-project-orchestrator": "Apiary lead instructions",
};

function contextLabel(tag: string): string {
  return CONTEXT_LABELS[tag] ?? tag.replace(/^apiary-/, "Apiary ").replace(/-/g, " ");
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function shortId(id: string): string {
  return id.replace(/^(proof|project|ws|question)-/, "").slice(0, 8);
}

export function senderName(from: unknown, nameOf: NameOf): string {
  if (typeof from !== "string" || from.length === 0) return "Honeybee";
  if (from === "operator") return "Apiary";
  if (from === "rpc") return "Honeybee";
  if (from.startsWith("hive:")) return "Honeybee";
  const remote = /^remote:([^/]+)\/(.+)$/.exec(from);
  const id = remote ? remote[2]! : from;
  const known = nameOf(id);
  if (known) return known;
  const node = remote && !UUID.test(remote[1]!) ? ` on ${remote[1]}` : "";
  return UUID.test(id) ? `bee ${shortId(id)}${node}` : `${id}${node}`;
}

function hiveLabel(header: string, meta: Record<string, unknown>): string {
  if (header.startsWith("Hive buz message")) return "message";
  if (header.startsWith("Hive automated message")) return "automated";
  if (header.startsWith("Hive answer")) return "answer";
  if (header.startsWith("Hive notice that your question was dismissed")) return "question dismissed";
  if (typeof meta.kind === "string" && meta.kind.length > 0) return meta.kind.replace(/[._]/g, " ");
  return header.replace(/^Hive /, "").replace(/\..*$/, "");
}

function hiveBody(label: string, body: string): string {
  let text = body.trim();
  if (label === "automated") text = text.replace(/^Apiary:\s*/, "").replace(/\bproof proof-[0-9a-f]+ /g, "proof ").replace(/\b([0-9a-f]{7})[0-9a-f]{33}\b/g, "$1");
  if (label === "answer") text = text.replace(/^\[answer to question [^\]]*\]\s*/, "");
  if (label === "question dismissed" && /^Your question was dismissed without an answer\.?$/.test(text)) text = "";
  return text;
}

function metaOf(json: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(json);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const meta = parsed as Record<string, unknown>;
    return typeof meta.version === "number" && (typeof meta.from === "string" || typeof meta.kind === "string") ? meta : null;
  } catch {
    return null;
  }
}

function hiveCard(header: string, meta: Record<string, unknown>, body: string, nameOf: NameOf): Card {
  const label = hiveLabel(header, meta);
  const at = typeof meta.sentAt === "string" ? meta.sentAt : null;
  return { kind: "hive", label, sender: senderName(meta.from, nameOf), at, urgent: meta.tier === "interrupt", body: hiveBody(label, body), raw: body.trim(), meta };
}

export function readCard(role: string, text: string, nameOf: NameOf, compactSummary = false): Card {
  const trimmed = text.replace(/^\s+/, "");
  if (role === "user" && (compactSummary || trimmed.startsWith("This session is being continued from a previous conversation"))) return { kind: "context", label: "summary of the earlier conversation", text: trimmed };
  if (/^\[Request interrupted by user[^\]]*\]\s*$/.test(trimmed)) return { kind: "interrupted" };
  const envelope = ENVELOPE.exec(trimmed);
  if (envelope) {
    const meta = metaOf(envelope[2]!);
    if (meta) return hiveCard(envelope[1]!, meta, envelope[3] ?? "", nameOf);
  }
  const folds: Array<{ label: string; text: string }> = [];
  const rest = text.replace(CONTEXT_BLOCK, (_, tag: string, inner: string) => {
    folds.push({ label: contextLabel(tag), text: inner.trim() });
    return "";
  });
  return { kind: "plain", text: rest.replace(/^\s+/, "").replace(/\s+$/, ""), folds };
}

export function readableLinks(text: string, nameOf: NameOf): string {
  return text
    .replace(/\[([^\]\n]+)\]\((apiary:\/\/[^)\s]+)\)/g, "$1")
    .replace(/apiary:\/\/([a-z-]+)\/([A-Za-z0-9._:-]+)/g, (_, kind: string, id: string) => (kind === "bee" ? nameOf(id) ?? `bee ${shortId(id)}` : `${kind} ${shortId(id)}`));
}

export function readableAttachments(text: string): string {
  return text.replace(/\[image (\d+): \/[^\]\n]*\/\.skep\/attachments\/[0-9a-z]+-([^\]\/\n]+)\]/g, "[image $1: $2]");
}

export function splitQuiet(text: string): { text: string; quiet: boolean } {
  const match = /\s*<quiet\s*\/>\s*$/.exec(text);
  return match ? { text: text.slice(0, match.index), quiet: true } : { text, quiet: false };
}

export function quoteHeader(line: string): string | null {
  const match = /^\[(?:Quoting|Reply to) (.+?)(?: · [^\]]*)?\]$/.exec(line);
  return match ? match[1]! : null;
}

export function shortTime(iso: string | null, now: number = Date.now()): string {
  if (!iso) return "";
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const clock = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
  const today = new Date(now);
  if (at.getFullYear() === today.getFullYear() && at.getMonth() === today.getMonth() && at.getDate() === today.getDate()) return clock;
  return `${at.getDate()} ${at.toLocaleString("en-GB", { month: "short" })} ${clock}`;
}
