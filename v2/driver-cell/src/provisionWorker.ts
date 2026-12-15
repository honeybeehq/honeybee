import { parentPort, workerData } from "node:worker_threads";
import { gitImagesRootForCells, refreshGitImage } from "./gitImage.ts";
import { cellPaths } from "./layout.ts";
import { readLedger } from "./ledger.ts";
import { emptyProvisionTiming, provisionCell, restoreWipAfterProvision, type ProvisionedCell, type ProvisionRequest } from "./provision.ts";
import { spawnClock, type ProvisionTiming } from "../../core/src/spawnTiming.ts";
import { indexEntryCount } from "./layout.ts";
import type { WorkRestoreOutcome } from "./work.ts";
import { isNonRetryableProvisionError } from "./partialClone.ts";
import { claimFromPool } from "./warmPool.ts";

interface ProvisionWorkerData {
  cellsRoot: string;
  request: ProvisionRequest;
  opId: string;
  disableCow: boolean;
  useGitImages: boolean;
  gitImagesRoot?: string;
  claimFromPool?: boolean;
}

interface ProvisionWorkerResult {
  ok: boolean;
  error?: string;
  retryable?: boolean;
  wipRestore?: { restored: boolean; reason: string | null };
  workRestore?: WorkRestoreOutcome;
  timing?: ProvisionTiming;
}

interface MaintenanceStart {
  kind: "refresh_git_image";
}

const MAINTENANCE_FALLBACK_MS = 30_000;

async function waitForMaintenanceStart(): Promise<void> {
  const port = parentPort;
  if (port == null) return;
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      port.off("message", onMessage);
      resolve();
    };
    const onMessage = (message: MaintenanceStart): void => {
      if (message?.kind === "refresh_git_image") done();
    };
    const timer = setTimeout(done, MAINTENANCE_FALLBACK_MS);
    port.on("message", onMessage);
  });
}

function tryClaim(cellsRoot: string, request: ProvisionRequest): ProvisionedCell | null {
  try {
    return claimFromPool(cellsRoot, request);
  } catch {
    return null;
  }
}

const data = workerData as ProvisionWorkerData;
let provisionedFreshImage = false;

try {
  const request = data.request;
  const paths = cellPaths(data.cellsRoot, request.wrapper, request.repoName, request.cellId);
  const ledger = readLedger(paths.ledgerPath);
  // `replayed` stays false when an incomplete operation resumes. Remember the
  // pre-call state so only a genuinely first provisioning can skip its retry.
  const hadProvisionAttempt = ledger != null && Object.keys(ledger.operations).length > 0;
  const tryPool = data.claimFromPool === true && !hadProvisionAttempt;
  const claimStartedAt = spawnClock();
  const claimed = tryPool ? tryClaim(data.cellsRoot, request) : null;
  const poolClaim = tryPool ? spawnClock() - claimStartedAt : null;
  const cell = claimed
    ? restoreWipAfterProvision({ ...claimed, timing: emptyProvisionTiming({ poolHit: true, copyMode: claimed.copyMode }) }, request)
    : provisionCell(data.cellsRoot, request, data.opId, {
      disableCow: data.disableCow,
      useGitImages: data.useGitImages,
      gitImagesRoot: data.gitImagesRoot,
    });
  provisionedFreshImage = !hadProvisionAttempt && !cell.replayed && cell.copyMode === "image-cow";
  const timing = cell.timing ? { ...cell.timing, ms: { ...cell.timing.ms, poolClaim } } : undefined;
  parentPort?.postMessage({ ok: true, ...(cell.wipRestore ? { wipRestore: cell.wipRestore } : {}), ...(cell.workRestore ? { workRestore: cell.workRestore } : {}), ...(timing ? { timing } : {}) } satisfies ProvisionWorkerResult);
  if (timing && !timing.replayed) parentPort?.postMessage({ kind: "files", files: indexEntryCount(cell.paths.spaceDir) });
} catch (error) {
  parentPort?.postMessage({
    ok: false,
    error: error instanceof Error ? error.message : String(error),
    ...(isNonRetryableProvisionError(error) ? { retryable: false } : {}),
  } satisfies ProvisionWorkerResult);
  process.exitCode = 1;
}

// Fresh image placement already validated the requested graph. Replays and
// fallback placements keep the deferred retry because the image may be gone
// or stale. A cache failure never turns a provisioned Cell into a failed start.
if (process.exitCode == null && data.useGitImages && !data.disableCow && !provisionedFreshImage) {
  await waitForMaintenanceStart();
  try {
    refreshGitImage(
      data.gitImagesRoot ?? gitImagesRootForCells(data.cellsRoot),
      data.request.originRepo,
      data.request.sha,
    );
  } catch {
    // A later Cell retries under the per-repository stale-safe build lock.
  }
}
