import { RpcError } from "../../daemon/src/protocol.ts";
import { hivedCall, kernelAction, type ActOutcome, type KeyedAct } from "./acts.ts";
import { LinkUnavailableError, type HivedLink } from "./link.ts";

const NOT_EXECUTED = new Set(["daemon_starting", "protocol_mismatch", "local_peer_credentials_unavailable"]);

export interface KernelExecution {
  readonly answering: boolean;
  readonly first?: Promise<void>;
  readonly refusal?: string | null;
  execute(key: string, type: string, payload: Record<string, unknown>): Promise<{ ok: true; result: unknown } | { ok: false; code: string; error: string } | { unconfirmed: string } | { lost: string } | { held: string }>;
  takeBack?(key: string): Promise<{ ok: true } | { ok: false; code: string; error: string } | { unavailable: string }>;
}

export type HivedRequester = Pick<HivedLink, "request" | "live">;

export class Sender {
  private readonly hived: HivedRequester;
  private readonly kernel: KernelExecution | null;

  constructor(hived: HivedRequester, kernel: KernelExecution | null) {
    this.hived = hived;
    this.kernel = kernel;
  }

  get lane(): "apiary" | "honeybee" {
    return this.kernel?.answering ? "apiary" : "honeybee";
  }

  private readonly handed = new Set<string>();

  markHanded(keys: Iterable<string>): void {
    for (const key of keys) this.handed.add(key);
  }

  async run(keyedAct: KeyedAct): Promise<ActOutcome> {
    if (this.kernel?.first) await this.kernel.first;
    const before = this.handed.has(keyedAct.key);
    this.handed.add(keyedAct.key);
    const outcome = this.kernel?.answering ? await this.viaKernel(this.kernel, keyedAct) : await this.viaHived(keyedAct);
    return settleAcrossLanes(outcome, before);
  }

  private async viaKernel(kernel: KernelExecution, keyedAct: KeyedAct): Promise<ActOutcome> {
    const { type, payload } = kernelAction(keyedAct.act);
    const outcome = await kernel.execute(keyedAct.key, type, payload);
    if ("lost" in outcome) {
      const finished = await this.viaHived(keyedAct);
      if (finished.status === "unsent") return { status: "unconfirmed", lane: "apiary", message: `${outcome.lost}, and Honeybee could not be asked yet` };
      if (finished.status === "refused" && finished.code !== "idempotency_conflict") return { status: "unconfirmed", lane: "apiary", message: `${outcome.lost}; Honeybee then answered ${finished.code}, which cannot prove the act was not saved` };
      return finished.status === "done" ? { ...finished, resumed: outcome.lost } : finished;
    }
    if ("held" in outcome) return { status: "held", lane: "apiary", message: outcome.held };
    if ("unconfirmed" in outcome) return { status: "unconfirmed", lane: "apiary", message: outcome.unconfirmed };
    if (outcome.ok) return { status: "done", lane: "apiary", result: outcome.result, deduped: deduped(outcome.result) };
    return { status: "refused", lane: "apiary", code: outcome.code, message: outcome.error };
  }

  private async viaHived(keyedAct: KeyedAct): Promise<ActOutcome> {
    const { verb, params } = hivedCall(keyedAct);
    try {
      const result = await this.hived.request<unknown>(verb, params);
      return { status: "done", lane: "honeybee", result, deduped: deduped(result) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (error instanceof LinkUnavailableError) return { status: "unsent", lane: "honeybee", message };
      if (error instanceof RpcError && NOT_EXECUTED.has(error.code)) return { status: "unsent", lane: "honeybee", message };
      if (error instanceof RpcError && error.code === "invalid_request" && keyedAct.act.kind === "send") return { status: "unconfirmed", lane: "honeybee", message: `${message} (Honeybee answers an unexpected failure this way too, so this send may have been saved)` };
      if (error instanceof RpcError) return { status: "refused", lane: "honeybee", code: error.code, message };
      return { status: "unconfirmed", lane: "honeybee", message };
    }
  }
}

function deduped(result: unknown): boolean {
  return typeof result === "object" && result !== null && (result as { deduped?: unknown }).deduped === true;
}

export function settleAcrossLanes(outcome: ActOutcome, handedBefore: boolean): ActOutcome {
  if (outcome.status !== "refused") return outcome;
  if (outcome.code === "idempotency_conflict") return { status: "done", lane: outcome.lane, result: null, deduped: true, resumed: "this key already holds a saved act from the other lane" };
  if (handedBefore) return { status: "unconfirmed", lane: outcome.lane, message: `${outcome.message} (this act was handed over before, so a refusal now cannot prove it was not saved)` };
  return outcome;
}
