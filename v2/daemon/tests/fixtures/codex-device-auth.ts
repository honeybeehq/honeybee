/**
 * `codex login --device-auth` output, byte for byte as captured from
 * codex-cli 0.156.1 on 2026-12-07 (only the one-time code varies). Codex
 * colors the version, the link and the code even on a pipe; under a
 * pseudo-terminal every line ends in `\r\n`.
 */
export const CODEX_DEVICE_URL = "https://auth.openai.com/codex/device";
export const CODEX_DEVICE_CODE = "OJH8-1GO72";
export const CODEX_DEVICE_CUE_LINE = "2. Enter this one-time code \u001b[90m(expires in 15 minutes)\u001b[0m";

export function codexDeviceAuthOutput(eol: "\n" | "\r\n", code: string = CODEX_DEVICE_CODE): string {
  return [
    "",
    "Welcome to Codex [v\u001b[90m0.156.1\u001b[0m]",
    "\u001b[90mOpenAI's command-line coding agent\u001b[0m",
    "",
    "Follow these steps to sign in with ChatGPT using device code authorization:",
    "",
    "1. Open this link in your browser and sign in to your account",
    `   \u001b[94m${CODEX_DEVICE_URL}\u001b[0m`,
    "",
    CODEX_DEVICE_CUE_LINE,
    `   \u001b[94m${code}\u001b[0m`,
    "",
    "\u001b[90mContinue only if you started this login in Codex. If a website or another person gave you this code, cancel.\u001b[0m",
    "",
    "",
  ].join(eol);
}

export function withoutColor(output: string): string {
  return output.replace(/\u001b\[[0-9;]*m/g, "");
}

export function splitAfterCueLine(output: string, eol: "\n" | "\r\n"): [string, string] {
  const cut = output.indexOf(CODEX_DEVICE_CUE_LINE) + CODEX_DEVICE_CUE_LINE.length + eol.length;
  return [output.slice(0, cut), output.slice(cut)];
}
