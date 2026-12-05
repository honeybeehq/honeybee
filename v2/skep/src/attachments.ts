import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { accessSync, closeSync, constants, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, openSync, readSync, statSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, extname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CLIENT_NAME } from "./name.ts";

export interface ImageFile {
  path: string;
  name: string;
}

export type PastedPaths =
  | { kind: "text" }
  | { kind: "images"; images: ImageFile[] }
  | { kind: "unreadable"; path: string; reason: string };

const IMAGE_EXTENSIONS = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp"]);
const MAX_IMAGE_BYTES = 30 * 1024 * 1024;

export function splitPastedPaths(input: string): string[] | null {
  const text = input.trim();
  if (text.length === 0) return null;
  const tokens: string[] = [];
  let current = "";
  let started = false;
  let quote: "'" | '"' | null = null;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (quote) {
      if (char === quote) quote = null;
      else if (char === "\\" && quote === '"' && index + 1 < text.length && /["\\$`]/.test(text[index + 1]!)) current += text[++index];
      else current += char;
      continue;
    }
    if (char === "'" || char === '"') {
      quote = char;
      started = true;
      continue;
    }
    if (char === "\\" && index + 1 < text.length) {
      current += text[++index];
      started = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (started) tokens.push(current);
      current = "";
      started = false;
      continue;
    }
    current += char;
    started = true;
  }
  if (quote) return null;
  if (started) tokens.push(current);
  const paths = tokens.map((token) => asPath(token));
  return paths.every((path): path is string => path !== null) ? paths : null;
}

function asPath(token: string, home = homedir()): string | null {
  if (token.startsWith("file://")) {
    try {
      return fileURLToPath(token);
    } catch {
      return null;
    }
  }
  if (token === "~" || token.startsWith("~/")) return join(home, token.slice(1));
  return token.startsWith("/") ? token : null;
}

export function sniffImage(path: string): string | null {
  let fd: number;
  try {
    fd = openSync(path, "r");
  } catch {
    return null;
  }
  try {
    const head = Buffer.alloc(12);
    const read = readSync(fd, head, 0, 12, 0);
    return imageType(head.subarray(0, read));
  } finally {
    closeSync(fd);
  }
}

export function imageType(head: Uint8Array): string | null {
  const bytes = Buffer.from(head);
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpeg";
  if (bytes.length >= 6 && /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString("latin1"))) return "gif";
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
  return null;
}

export function imageAt(path: string): ImageFile | Exclude<PastedPaths, { kind: "images" }> {
  const looksLikeImage = IMAGE_EXTENSIONS.has(extname(path).toLowerCase());
  let size: number;
  try {
    const stat = statSync(path);
    if (!stat.isFile()) return { kind: "text" };
    size = stat.size;
  } catch (error) {
    if (!looksLikeImage) return { kind: "text" };
    return { kind: "unreadable", path, reason: (error as NodeJS.ErrnoException).code === "ENOENT" ? "no such file" : "cannot be read" };
  }
  if (!sniffImage(path)) return looksLikeImage ? { kind: "unreadable", path, reason: "not a PNG, JPEG, GIF or WebP image" } : { kind: "text" };
  if (size > MAX_IMAGE_BYTES) return { kind: "unreadable", path, reason: "larger than 30 MB" };
  return { path, name: basename(path) };
}

export function pastedImages(input: string): PastedPaths {
  const paths = splitPastedPaths(input);
  if (!paths) return { kind: "text" };
  const images: ImageFile[] = [];
  for (const path of paths) {
    const found = imageAt(path);
    if ("kind" in found) return found;
    images.push(found);
  }
  return { kind: "images", images };
}

export type AttachmentFolder = { folder: string } | { problem: string };

export function attachmentFolder(cwd: string | null | undefined): AttachmentFolder {
  if (!cwd || !isAbsolute(cwd)) return { problem: "skep does not know this session's working folder yet" };
  try {
    if (!statSync(cwd).isDirectory()) return { problem: `${cwd} is not a folder on this computer` };
  } catch {
    return { problem: `this session's folder ${cwd} is not on this computer` };
  }
  const root = join(cwd, `.${CLIENT_NAME}`);
  const folder = join(root, "attachments");
  try {
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    const ignore = join(root, ".gitignore");
    if (!existsSync(ignore)) writeFileSync(ignore, "*\n");
    accessSync(folder, constants.W_OK);
    return { folder };
  } catch (error) {
    return { problem: `skep cannot write to ${root} (${(error as NodeJS.ErrnoException).code ?? "error"})` };
  }
}

function storedName(name: string, now = Date.now()): string {
  const safe = name.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "image";
  return `${now.toString(36)}${randomBytes(2).toString("hex")}-${safe}`;
}

export function storeImage(folder: string, image: ImageFile): ImageFile {
  const path = join(folder, storedName(image.name));
  copyFileSync(image.path, path);
  return { path, name: image.name };
}

export type ClipboardRead =
  | { kind: "image"; image: ImageFile }
  | { kind: "text"; text: string }
  | { kind: "empty" }
  | { kind: "unavailable"; reason: string };

const MAC_CLIPBOARD_SCRIPT = `on run argv
  try
    set fileRef to the clipboard as «class furl»
    return "file:" & POSIX path of fileRef
  end try
  try
    set png to the clipboard as «class PNGf»
  on error
    return "none"
  end try
  set out to open for access (POSIX file (item 1 of argv)) with write permission
  try
    set eof out to 0
    write png to out
  end try
  close access out
  return "png"
end run`;

function run(command: string, args: string[], encoding: "utf8" | "buffer" = "utf8"): Promise<{ ok: boolean; out: string | Buffer }> {
  return new Promise((resolve) => {
    execFile(command, args, { timeout: 5000, maxBuffer: 64 * 1024 * 1024, encoding }, (error, stdout) => {
      resolve({ ok: !error, out: stdout });
    });
  });
}

async function onPath(command: string): Promise<boolean> {
  return (await run("/bin/sh", ["-c", `command -v ${command}`])).ok;
}

export function discardStaged(image: ImageFile): void {
  if (basename(join(image.path, "..")).startsWith(`${CLIENT_NAME}-clipboard-`)) rmSync(join(image.path, ".."), { recursive: true, force: true });
}

export async function writeClipboard(text: string, platform = process.platform): Promise<{ ok: true } | { ok: false; reason: string }> {
  const tools: Array<[string, string[]]> = platform === "darwin" ? [["pbcopy", []]] : [["wl-copy", []], ["xclip", ["-selection", "clipboard"]], ["xsel", ["--clipboard", "--input"]]];
  for (const [tool, args] of tools) {
    if (platform !== "darwin" && !(await onPath(tool))) continue;
    const ok = await new Promise<boolean>((resolve) => {
      const child = spawn(tool, args, { stdio: ["pipe", "ignore", "ignore"] });
      child.on("error", () => resolve(false));
      child.on("exit", (code) => resolve(code === 0));
      child.stdin.end(text);
    });
    if (ok) return { ok: true };
  }
  return { ok: false, reason: platform === "darwin" ? "pbcopy failed" : "no clipboard tool (install wl-clipboard or xclip)" };
}

export async function readClipboard(platform = process.platform): Promise<ClipboardRead> {
  const staging = mkdtempSync(join(tmpdir(), `${CLIENT_NAME}-clipboard-`));
  const target = join(staging, "clipboard.png");
  const read = await readInto(target, platform);
  if (read.kind !== "image" || read.image.path !== target) rmSync(staging, { recursive: true, force: true });
  return read;
}

async function readInto(target: string, platform: NodeJS.Platform): Promise<ClipboardRead> {
  if (platform === "darwin") {
    const answer = await run("osascript", ["-e", MAC_CLIPBOARD_SCRIPT, target]);
    const said = String(answer.out).trim();
    if (answer.ok && said === "png" && sniffImage(target)) return { kind: "image", image: { path: target, name: "clipboard.png" } };
    if (answer.ok && said.startsWith("file:")) {
      const found = imageAt(said.slice(5));
      if (!("kind" in found)) return { kind: "image", image: found };
    }
    const text = await run("pbpaste", []);
    if (!text.ok) return { kind: "unavailable", reason: "pbpaste failed" };
    return String(text.out).length > 0 ? { kind: "text", text: String(text.out) } : { kind: "empty" };
  }
  if (await onPath("wl-paste")) return linuxRead(target, "wl-paste", ["--list-types"], (type) => ["--type", type], ["--no-newline"]);
  if (await onPath("xclip")) return linuxRead(target, "xclip", ["-selection", "clipboard", "-t", "TARGETS", "-o"], (type) => ["-selection", "clipboard", "-t", type, "-o"], ["-selection", "clipboard", "-o"]);
  return { kind: "unavailable", reason: "no clipboard tool (install wl-clipboard or xclip)" };
}

async function linuxRead(target: string, tool: string, list: string[], typed: (type: string) => string[], plain: string[]): Promise<ClipboardRead> {
  const types = String((await run(tool, list)).out).split(/\s+/);
  const type = ["image/png", "image/jpeg", "image/gif", "image/webp"].find((candidate) => types.includes(candidate));
  if (type) {
    const data = await run(tool, typed(type), "buffer");
    if (data.ok && imageType(data.out as Buffer)) {
      writeFileSync(target, data.out as Buffer, { mode: 0o600 });
      return { kind: "image", image: { path: target, name: `clipboard.${type.slice(6)}` } };
    }
  }
  const text = await run(tool, plain);
  return text.ok && String(text.out).length > 0 ? { kind: "text", text: String(text.out) } : { kind: "empty" };
}
