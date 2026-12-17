import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { open, realpath } from "node:fs/promises";
import { constants } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "smol-toml";
import { parseClaudeCredentials, resolveExecutable } from "../../core/src/index.ts";
import { claudeKeychainService, keychainAvailable, securityExecutable } from "./nativeKeychain.ts";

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

async function subscriptionStatus(harness: "claude" | "codex", home: string, userHome: string, command: string): Promise<boolean> {
  const executable = resolveExecutable(command)?.path;
  if (!executable) return false;
  const env: NodeJS.ProcessEnv = { HOME: userHome, PATH: process.env.PATH, USER: process.env.USER, LANG: "C" };
  if (harness === "codex") env.CODEX_HOME = home;
  else if (home !== resolve(userHome, ".claude")) env.CLAUDE_CONFIG_DIR = home;
  return new Promise((done) => {
    execFile(resolve(executable), harness === "claude" ? ["auth", "status"] : ["login", "status"], { env, cwd: userHome, timeout: 3000, maxBuffer: 16384 }, (error, out, err) => {
      if (error) return done(false);
      if (harness === "codex") return done(/^Logged in using ChatGPT\s*$/m.test(err) || /^Logged in using ChatGPT\s*$/m.test(out));
      try {
        const status = JSON.parse(out);
        done(status?.loggedIn === true && status.authMethod === "claude.ai");
      } catch {
        done(false);
      }
    });
  });
}

export async function nativeSubscription(harness: "claude" | "codex", home: string, darwin: boolean, now: number, userHome: string, command: string): Promise<NativeSource | null> {
  const source = (file: string, subscription = true): NativeSource => ({ home, files: [file], subscription });
  if (harness === "claude") {
    if (darwin && await item(claudeKeychainService(home))) {
      return await subscriptionStatus(harness, home, userHome, command) ? source("keychain") : null;
    }
    const login = parseClaudeCredentials(await smallFile(join(home, ".credentials.json")));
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
    if (await item("Codex Auth", key)) return source("keychain", await subscriptionStatus(harness, home, userHome, command));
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
