import { Transaction } from "@mysten/sui/transactions";
import { normalizeSuiAddress } from "@mysten/sui/utils";
import type { Deployment } from "notyeti";

/** Why the sponsor won't pay. The message is safe to show. */
export class NotSponsored extends Error {}

export interface Policy {
  deployment: Deployment;
  sponsor: string;
  /** Most gas one transaction may burn, in MIST. */
  maxBudget: bigint;
  /** Networks have an id, so a testnet signature can't be replayed elsewhere. */
  chain: string;
  epoch: number;
  /** The network's reference price. Paying more than that only buys a place in the queue. */
  gasPrice: bigint;
}

const MAX_BYTES = 16_384;
const MAX_COMMANDS = 16;
const FRAMEWORK = new Set([
  "0x1::option::some", "0x1::option::none",
  "0x2::coin::into_balance", "0x2::coin::from_balance", "0x2::coin::redeem_funds", "0x2::coin::send_funds", "0x2::coin::destroy_zero",
  "0x2::balance::redeem_funds", "0x2::balance::send_funds",
].map((t) => { const [pkg, ...rest] = t.split("::"); return [normalizeSuiAddress(pkg!), ...rest].join("::"); }));

/**
 * Decides whether the sponsor pays for this transaction, and returns its sender and budget.
 *
 * The sponsor signs the whole transaction, so anything here that could reach the
 * sponsor's own money has to be refused: the gas coin, withdrawals from the
 * sponsor's balance, a budget without a ceiling, a signature that never expires.
 */
export function vet(bytes: Uint8Array, p: Policy): { sender: string; budget: bigint } {
  const no = (why: string) => { throw new NotSponsored(why); };
  if (bytes.length > MAX_BYTES) no("This transaction is too large");
  let data: ReturnType<Transaction["getData"]>;
  try { data = Transaction.from(bytes).getData(); } catch { return no("This isn't a transaction")!; }

  const sponsor = normalizeSuiAddress(p.sponsor);
  const sender = data.sender && normalizeSuiAddress(data.sender);
  if (!sender || sender === sponsor) return no("The sender has to be a trader")!;

  const gas = data.gasData;
  if (!gas.owner || normalizeSuiAddress(gas.owner) !== sponsor) no("Gas isn't assigned to the sponsor");
  if (gas.payment?.length !== 0) no("Gas has to come from the sponsor's balance, not from coins");
  if (!gas.budget || BigInt(gas.budget) > p.maxBudget) no("The gas budget is too high");
  if (!gas.price || BigInt(gas.price) > p.gasPrice) no("The gas price is above the network's own");

  // Two kinds with the same limits. Nodes fill in the second one, which also names the validators that may propose it.
  const end = data.expiration;
  const until = end?.$kind === "ValidDuring" ? end.ValidDuring : end?.$kind === "Validity" ? end.Validity : null;
  if (!until || until.chain !== p.chain) no("Wrong network");
  if (until!.maxEpoch === null || Number(until!.maxEpoch) > p.epoch + 1) no("The transaction has to expire within a day or so");

  for (const input of data.inputs) {
    if (input.$kind === "FundsWithdrawal" && input.FundsWithdrawal.withdrawFrom.$kind !== "Sender") {
      no("Only the sender's own money can be used");
    }
  }

  const { core, adapter, tap, diary } = p.deployment;
  const ours = new Set([core, adapter, ...(tap ? [tap.package] : []), ...(diary ? [diary.package] : [])].map((id) => normalizeSuiAddress(id)));
  if (data.commands.length === 0 || data.commands.length > MAX_COMMANDS) no("Too many steps");
  let relevant = false;
  for (const command of data.commands) {
    if (mentionsGasCoin(command)) no("The gas coin can't be used");
    if (command.$kind === "MoveCall") {
      const { package: pkg, module, function: fn } = command.MoveCall;
      const id = normalizeSuiAddress(pkg);
      if (ours.has(id)) relevant = true;
      else if (!FRAMEWORK.has(`${id}::${module}::${fn}`)) no(`The sponsor doesn't pay for ${module}::${fn}`);
    } else if (!["TransferObjects", "SplitCoins", "MergeCoins"].includes(command.$kind)) {
      no(`The sponsor doesn't pay for ${command.$kind}`);
    }
  }
  if (!relevant) no("This has nothing to do with Not Yeti");
  return { sender, budget: BigInt(gas.budget!) };
}

function mentionsGasCoin(value: unknown): boolean {
  if (typeof value !== "object" || value === null) return false;
  if ("$kind" in value && value.$kind === "GasCoin") return true;
  return Object.values(value).some(mentionsGasCoin);
}
