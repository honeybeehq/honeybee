import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { open, realpath } from "node:fs/promises";
import { constants, readFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { parse } from "smol-toml";
import { parseClaudeCredentials, resolveExecutable } from "../../core/src/index.ts";
import { claudeKeychainService, keychainAvailable, securityExecutable, underTest } from "./nativeKeychain.ts";

export interface NativeSource {
  home: string;
  files: string[];
  subscription?: boolean;
}

async function smallFile(path: string): Promise<string | null> {
  try {
    const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await file.stat();
      if (!stat.isFile() || stat.size === 0 || stat.size > 1024 * 1024) return null;
      const buffer = Buffer.alloc(stat.size);
      const { bytesRead } = await file.read(buffer);
      return buffer.toString("utf8", 0, bytesRead);
    } finally {
      await file.close();
    }
  } catch {
    return null;
  }
}

async function item(service: string, account?: string): Promise<boolean> {
  if (!keychainAvailable()) return false;
  try {
    const args = ["find-generic-password", "-s", service];
    if (account) args.push("-a", account);
    const security = securityExecutable();
    return await new Promise<boolean>((done) => {
      execFile(security === "security" ? "/usr/bin/security" : security, args, { timeout: 1500, maxBuffer: 16384 }, (error) => done(!error));
    });
  } catch {
    return false;
  }
}

type CliAuthState = "subscription" | "signed_in" | "signed_out" | "unavailable";

function cliAuthExecutable(command: string, dataDir?: string, env: NodeJS.ProcessEnv = process.env): string | null {
  const executable = resolveExecutable(command, { dataDir })?.path;
  if (!executable) return null;
  const resolved = resolve(executable);
  if (!underTest(env)) return resolved;
  if (!isAbsolute(command)) return null;
  try {
    if (!readFileSync(resolved).subarray(0, 2).equals(Buffer.from("#!"))) return null;
  } catch {
    return null;
  }
  return resolved;
}

async function cliAuthStatus(harness: "claude" | "codex", home: string, userHome: string, command: string, dataDir?: string): Promise<CliAuthState> {
  const executable = cliAuthExecutable(command, dataDir);
  if (!executable) return "unavailable";
  const env: NodeJS.ProcessEnv = { HOME: userHome, PATH: process.env.PATH, USER: process.env.USER, LANG: "C" };
  if (harness === "codex") env.CODEX_HOME = home;
  else if (home !== resolve(userHome, ".claude")) env.CLAUDE_CONFIG_DIR = home;
  return new Promise((done) => {
    execFile(executable, harness === "claude" ? ["auth", "status"] : ["login", "status"], { env, cwd: userHome, timeout: 3000, maxBuffer: 16384 }, (error, out, err) => {
      if (harness === "claude") {
        try {
          const status = JSON.parse(out);
          if (status && typeof status === "object" && typeof status.loggedIn === "boolean") {
            if (status.loggedIn) return done(status.authMethod === "claude.ai" ? "subscription" : "signed_in");
            return done("signed_out");
          }
        } catch {}
        return done("unavailable");
      }
      if (error) return done("signed_out");
      if (/^Logged in using ChatGPT\s*$/m.test(err) || /^Logged in using ChatGPT\s*$/m.test(out)) return done("subscription");
      if (/^Logged in\b/m.test(err) || /^Logged in\b/m.test(out)) return done("signed_in");
      return done("unavailable");
    });
  });
}

export async function nativeSubscription(harness: "claude" | "codex", home: string, darwin: boolean, now: number, userHome: string, command: string, probeCli = false, dataDir?: string): Promise<NativeSource | null> {
  const source = (file: string, subscription = true): NativeSource => ({ home, files: [file], subscription });
  if (harness === "claude") {
    const hasKeychain = darwin && await item(claudeKeychainService(home));
    const hasFile = await smallFile(join(home, ".credentials.json"));
    const shouldProbeCli = hasKeychain || probeCli || hasFile !== null;
    const status = shouldProbeCli ? await cliAuthStatus(harness, home, userHome, command, dataDir) : "unavailable";
    if (status === "subscription" || status === "signed_in") {
      const file = hasKeychain ? "keychain" : hasFile !== null ? ".credentials.json" : "cli";
      return source(file, status === "subscription");
    }
    if (status === "signed_out") return null;
    if (hasKeychain) return null;
    const login = parseClaudeCredentials(hasFile);
    if (login?.accessToken.trim() && (login.expiresAt > now || (login.refreshToken?.trim() && (login.refreshTokenExpiresAt === undefined || login.refreshTokenExpiresAt > now)))) return source(".credentials.json");
    return null;
  }

  const config = await smallFile(join(home, "config.toml"));
  let store;
  try {
    store = config && parse(config).cli_auth_credentials_store;
  } catch {
    return null;
  }
  if (store && store !== "file" && store !== "keyring" && store !== "auto") return null;
  if (darwin && (store === "keyring" || store === "auto")) {
    const path = await realpath(home).catch(() => home);
    const key = "cli|" + createHash("sha256").update(path).digest("hex").slice(0, 16);
    if (await item("Codex Auth", key)) {
      const status = await cliAuthStatus(harness, home, userHome, command, dataDir);
      return source("keychain", status === "subscription");
    }
  }
  if (store === "keyring") return null;
  try {
    const doc = JSON.parse(await smallFile(join(home, "auth.json")) ?? "null");
    const access = doc?.tokens?.access_token;
    if (typeof access === "string" && access.trim() && ((!doc.auth_mode && !doc.OPENAI_API_KEY) || doc.auth_mode === "chatgpt")) return source("auth.json");
    if (typeof doc?.OPENAI_API_KEY === "string" && doc.OPENAI_API_KEY.trim()) return source("auth.json", false);
  } catch {
    return null;
  }
  return null;
}
