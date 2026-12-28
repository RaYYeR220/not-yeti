import type { SuiGrpcClient } from "@mysten/sui/grpc";
import type { Signer } from "@mysten/sui/cryptography";
import { TransactionDataBuilder } from "@mysten/sui/transactions";
import { isValidTransactionSignature } from "@mysten/sui/verify";
import { networkInfo, refusalBudget, Unsure, type Deployment } from "notyeti";
import { NotSponsored, vet } from "./sponsor.ts";

/**
 * What one transaction may leave behind in storage deposits, in MIST. Whoever
 * deletes an object gets its deposit back, so without a ceiling a trader could
 * pile up objects at our expense and cash them in with their own gas.
 */
export const MAX_DEPOSIT = 15_000_000n;

/** Storage costs the same on every network, computing doesn't. */
export const maxBudget = (gasPrice: bigint) => MAX_DEPOSIT + gasPrice * 40_000n;

/** Is there enough in the sponsor's purse for the next transaction? */
export async function canPay(client: SuiGrpcClient, sponsor: string): Promise<boolean> {
  const [{ gasPrice }, { balance }] = await Promise.all([networkInfo(client), client.core.getBalance({ owner: sponsor })]);
  return BigInt(balance.addressBalance) >= maxBudget(gasPrice);
}

/**
 * Checks a transaction the trader has already signed, adds the sponsor's
 * signature and sends it. The co-signed bytes never leave this function, so
 * nobody can collect them and spend them later.
 */
export async function pay(o: {
  client: SuiGrpcClient; deployment: Deployment; sponsor: Signer; bytes: Uint8Array<ArrayBuffer>; signature: string;
  /** How long to look for a transaction after a lost answer, in milliseconds. */
  patience?: number;
}): Promise<{ digest: string }> {
  const { client, bytes, signature } = o;
  const { chain, epoch, gasPrice } = await networkInfo(client);
  const { sender, budget } = vet(bytes, {
    deployment: o.deployment, sponsor: o.sponsor.toSuiAddress(), maxBudget: maxBudget(gasPrice), chain, epoch, gasPrice,
  });
  if (!(await isValidTransactionSignature(bytes, signature, { client, address: sender }).catch(() => false))) {
    throw new NotSponsored("The trader's signature doesn't match");
  }
  // Sent again, for instance after a lost connection: it's on the chain already, so just say so.
  const digest = TransactionDataBuilder.getDigestFromBytes(bytes);
  if (await client.core.getTransaction({ digest }).then(() => true, () => false)) return { digest };
  const trial = await client.core.simulateTransaction({ transaction: bytes, include: { effects: true } });
  if (trial.$kind === "FailedTransaction") {
    // A refusal by the contract is worth having on the chain. But it might go through after all,
    // so its budget has to be too small to leave anything big behind.
    if (budget > refusalBudget(gasPrice)) throw new NotSponsored("This transaction would fail");
  } else {
    const { storageCost, storageRebate } = trial.Transaction.effects.gasUsed;
    if (BigInt(storageCost) - BigInt(storageRebate) > MAX_DEPOSIT) throw new NotSponsored("This transaction stores too much");
  }
  const own = await o.sponsor.signTransaction(bytes);
  await client.core.executeTransaction({ transaction: bytes, signatures: [signature, own.signature] })
    // The answer got lost. Did the transaction?
    .catch(() => client.core.waitForTransaction({ digest, timeout: o.patience ?? 8_000 }))
    .catch(() => { throw new Unsure(digest); });
  return { digest };
}
