import type { SuiGrpcClient } from "@mysten/sui/grpc";
import type { Signer } from "@mysten/sui/cryptography";
import { isValidTransactionSignature } from "@mysten/sui/verify";
import { networkInfo, type Deployment } from "notyeti";
import { NotSponsored, vet } from "./sponsor.ts";

/**
 * What one transaction may leave behind in storage deposits, in MIST. Whoever
 * deletes an object gets its deposit back, so without a ceiling a trader could
 * pile up objects at our expense and cash them in with their own gas.
 */
export const MAX_DEPOSIT = 20_000_000n;

/** Storage costs the same on every network, computing doesn't. */
export const maxBudget = (gasPrice: bigint) => MAX_DEPOSIT + gasPrice * 40_000n;

/**
 * Checks a transaction the trader has already signed, adds the sponsor's
 * signature and sends it. The co-signed bytes never leave this function, so
 * nobody can collect them and spend them later.
 */
export async function pay(o: {
  client: SuiGrpcClient; deployment: Deployment; sponsor: Signer; bytes: Uint8Array<ArrayBuffer>; signature: string;
  /** Says no if this trader has had enough for now. Asked only once we know it's really them. */
  allows?: (sender: string) => Promise<boolean>;
}): Promise<{ digest: string }> {
  const { client, bytes, signature } = o;
  const { chain, epoch, gasPrice } = await networkInfo(client);
  const { sender } = vet(bytes, {
    deployment: o.deployment, sponsor: o.sponsor.toSuiAddress(), maxBudget: maxBudget(gasPrice), chain, epoch, gasPrice,
  });
  if (!(await isValidTransactionSignature(bytes, signature, { client, address: sender }).catch(() => false))) {
    throw new NotSponsored("The trader's signature doesn't match");
  }
  if (o.allows && !(await o.allows(sender))) throw new NotSponsored("That's a lot of transactions. Take a break and try again in ten minutes");
  const trial = await client.core.simulateTransaction({ transaction: bytes, include: { effects: true } });
  const { gasUsed } = (trial.Transaction ?? trial.FailedTransaction).effects;
  if (BigInt(gasUsed.storageCost) - BigInt(gasUsed.storageRebate) > MAX_DEPOSIT) {
    throw new NotSponsored("This transaction stores too much");
  }
  const own = await o.sponsor.signTransaction(bytes);
  const result = await client.core.executeTransaction({ transaction: bytes, signatures: [signature, own.signature] });
  return { digest: (result.Transaction ?? result.FailedTransaction).digest };
}
