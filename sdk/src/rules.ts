/** The rules an owner sets for themselves. All times are in milliseconds. */
export interface Rules {
  rebuyWindowMs: number;
  calmBuys: number;
  oversizePct: number;
  freezeMs: number;
  aiMaxMs: number;
  exitDelayMs: number;
}

export const DEFAULT_RULES: Rules = {
  rebuyWindowMs: 3_600_000,
  calmBuys: 2,
  oversizePct: 300,
  freezeMs: 600_000,
  aiMaxMs: 1_800_000,
  exitDelayMs: 3_600_000,
};

/** Smallest and largest value the contract accepts. */
export const RULE_BOUNDS: Record<keyof Rules, readonly [number, number]> = {
  rebuyWindowMs: [0, 86_400_000],
  calmBuys: [1, 10],
  oversizePct: [100, 10_000],
  freezeMs: [60_000, 3_600_000],
  aiMaxMs: [0, 1_800_000],
  exitDelayMs: [0, 86_400_000],
};

/** True if the change has to wait for the exit delay. Mirrors `rules::is_loosening`. */
export const isLoosening = (old: Rules, next: Rules): boolean =>
  next.rebuyWindowMs < old.rebuyWindowMs ||
  next.calmBuys > old.calmBuys ||
  next.oversizePct > old.oversizePct ||
  next.freezeMs < old.freezeMs ||
  next.aiMaxMs < old.aiMaxMs ||
  next.exitDelayMs < old.exitDelayMs;

export const REBUY = 1, CHURN = 2, OVERSIZE = 4;
export type Reason = "rebuy" | "churn" | "oversize";

/** Turns the contract's bitmask into names. An empty list means the buy is calm. */
export const reasons = (flags: number): Reason[] => {
  const out: Reason[] = [];
  if (flags & REBUY) out.push("rebuy");
  if (flags & CHURN) out.push("churn");
  if (flags & OVERSIZE) out.push("oversize");
  return out;
};
