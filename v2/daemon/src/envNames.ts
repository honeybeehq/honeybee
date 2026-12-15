export const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** A name the OS env block can carry unambiguously: non-empty, no `=`, no NUL. */
export function launchableEnvName(name: string): boolean {
  return name.length > 0 && !name.includes("=") && !name.includes("\0");
}
