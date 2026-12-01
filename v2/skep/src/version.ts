import { CLIENT_NAME } from "./name.ts";

declare const SKEP_BUILD_IDENTITY: string | undefined;

export interface BuildIdentity {
  version?: string;
  sourceRevision?: string | null;
  dirty?: boolean | null;
}

export function builtIdentity(): BuildIdentity | null {
  if (typeof SKEP_BUILD_IDENTITY !== "string") return null;
  try {
    return JSON.parse(SKEP_BUILD_IDENTITY) as BuildIdentity;
  } catch {
    return null;
  }
}

export function versionLine(identity: BuildIdentity | null = builtIdentity()): string {
  if (!identity) return `${CLIENT_NAME}, run from source (not a built copy, so no commit is recorded)`;
  const commit = identity.sourceRevision ?? "an unknown commit";
  const tree = identity.dirty === true ? ", with uncommitted changes" : identity.dirty === false ? "" : ", tree state unknown";
  return `${CLIENT_NAME} ${identity.version ?? "?"} built from commit ${commit}${tree}`;
}
