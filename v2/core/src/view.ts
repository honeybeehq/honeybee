/**
 * B8 — the derived read model as a pure function. This is the ONE place the
 * user-facing questions (working / waiting_for_you / reachable / blocked) are
 * answered. `CoreStore.view()` calls it against the live store; the v2 CLI's
 * read-only SQLite fallback calls it against directly-read rows so a stale
 * read still derives through the same logic.
 */
import type { AccountPin, BeeDarkWakeHold, BeeRow, BeeTurnStop, BeeView, DeliveryConfirmation, Flag, QuotaRecoveryRow, RuntimeRow, ThreadWriterLockState } from "./types.ts";

function turnStopOf(bee: Partial<Pick<BeeRow, "account" | "lastTurnTrigger">>, heldTurn: QuotaRecoveryRow | null | undefined): BeeTurnStop | undefined {
  const trigger = bee.lastTurnTrigger;
  const stop = trigger?.endedAt != null ? trigger.stop : undefined;
  if (!trigger || trigger.endedAt == null || !stop) return undefined;
  const held = heldTurn != null && heldTurn.sourceGeneration === trigger.generation;
  return {
    reason: stop.reason,
    stopReason: stop.stopReason ?? null,
    errorCode: stop.errorCode ?? null,
    detail: stop.detail,
    resetsAt: stop.resetsAt ?? null,
    retryAfterSeconds: stop.retryAfterSeconds ?? null,
    account: bee.account ?? null,
    generation: trigger.generation,
    at: trigger.endedAt,
    held,
    heldMessageIds: held ? [...heldTurn.messageIds] : [],
    recoveryId: held ? heldTurn.id : null,
  };
}

export function deriveBeeView(
  beeId: string,
  bee: (Pick<BeeRow, "lifecycle" | "lastOutputAt" | "humanOutputMode" | "humanAcknowledgementTrackingSince" | "lastHumanAcknowledgementAt" | "unansweredHumanMessage"> & Partial<Pick<BeeRow, "account" | "lastTurnTrigger" | "agent" | "name">>) | null,
  runtime: RuntimeRow | null,
  flags: Flag[],
  opts: { readCursor?: number; automaticQuotaRecovery?: boolean; deliveryConfirmations?: DeliveryConfirmation[]; runtimeStartHeld?: boolean; darkWakeHold?: BeeDarkWakeHold | null; pendingSleepRetry?: boolean; threadWriterLock?: ThreadWriterLockState | null; heldTurn?: QuotaRecoveryRow | null; accountPin?: AccountPin | null; agyAgent?: boolean } = {},
): BeeView {
  if (!bee) {
    // Deleted (or never-existed) bee: unreachable — the one lifecycle that is.
    return {
      beeId,
      exists: false,
      lifecycle: null,
      generation: null,
      runtimeState: null,
      exitCause: null,
      working: false,
      waitingForYou: false,
      lastOutputAt: null,
      reachable: false,
      blocked: false,
      flags: [],
    };
  }
  const state = runtime?.state ?? null;
  const working = state === "booting" || state === "running";
  const unreadOutput =
    bee.lastOutputAt != null && (opts.readCursor == null || opts.readCursor < bee.lastOutputAt);
  const stalledQuotaRecovery = opts.automaticQuotaRecovery === true && state === "stopped" && flags.includes("spawn_failed");
  const turnStop = turnStopOf(bee, opts.heldTurn);
  const accountRequired = (opts.agyAgent ?? bee.agent === "agy") && !bee.account
    ? { code: "agy_account_required" as const, message: `this agy session has no agy account; bind one with hive bee swap-account ${bee.name ?? beeId} <agy account>` }
    : undefined;
  const autoRecovering = opts.automaticQuotaRecovery === true || opts.pendingSleepRetry === true;
  const sleepNeedsYou = turnStop?.reason === "sleep_interrupted" && opts.pendingSleepRetry !== true;
  const waitingForYou = accountRequired !== undefined && !working || !working && (flags.includes("auth_needed") || opts.runtimeStartHeld === true || opts.threadWriterLock === "retries_stopped" || turnStop?.reason === "provider_error" || sleepNeedsYou) || opts.deliveryConfirmations?.some(row => row.state === "held") === true || stalledQuotaRecovery || !autoRecovering && (state === "idle" || (state === "stopped" && unreadOutput));
  return {
    beeId,
    ...(opts.deliveryConfirmations?.length ? { deliveryConfirmations: opts.deliveryConfirmations } : {}),
    ...(opts.darkWakeHold ? { darkWakeHold: opts.darkWakeHold } : {}),
    ...(opts.threadWriterLock ? { threadWriterLock: opts.threadWriterLock } : {}),
    ...(turnStop ? { turnStop } : {}),
    ...(accountRequired ? { accountRequired } : {}),
    ...(opts.accountPin ? { accountPin: { scope: opts.accountPin.scope, id: opts.accountPin.id, account: opts.accountPin.account } } : {}),
    humanOutputMode: bee.humanOutputMode ?? "legacy",
    humanAcknowledgementTrackingSince: bee.humanAcknowledgementTrackingSince ?? null,
    lastHumanAcknowledgementAt: bee.lastHumanAcknowledgementAt ?? null,
    unansweredHumanMessage: bee.unansweredHumanMessage ?? null,
    exists: true,
    lifecycle: bee.lifecycle,
    generation: runtime?.generation ?? null,
    runtimeState: state,
    exitCause: runtime?.exitCause ?? null,
    working,
    waitingForYou,
    lastOutputAt: bee.lastOutputAt,
    reachable: true, // lifecycle ≠ deleted (deleted rows do not exist). Nothing else.
    blocked: flags.length > 0,
    flags,
  };
}
