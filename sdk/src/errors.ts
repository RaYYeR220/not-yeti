import { SimulationError, type SuiClientTypes } from "@mysten/sui/client";

export interface Refusal {
  /** The contract's own sentence, e.g. "Not yeti: this ice block is still frozen". */
  message: string;
  /** Name of the error in Move, e.g. "EStillFrozen". */
  code: string | null;
  module: string | null;
}

/** Turns a failed transaction into the sentence the contract wrote for it. */
export function refusal(error: SuiClientTypes.ExecutionError): Refusal {
  if (error.$kind === "MoveAbort") {
    const { cleverError, location } = error.MoveAbort;
    return {
      message: cleverError?.value ?? error.message,
      code: cleverError?.constantName ?? null,
      module: location?.module ?? null,
    };
  }
  return { message: error.message, code: null, module: null };
}

/** Same, for whatever a wallet or client threw. Null if the contract didn't refuse. */
export function refusalFrom(thrown: unknown): Refusal | null {
  for (let e = thrown; e instanceof Error; e = e.cause) {
    if (e instanceof SimulationError && e.executionError) return refusal(e.executionError);
  }
  return null;
}
