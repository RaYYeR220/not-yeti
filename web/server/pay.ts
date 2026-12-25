import type { SuiGrpcClient } from "@mysten/sui/grpc";
import type { Signer } from "@mysten/sui/cryptography";
import { isValidTransactionSignature } from "@mysten/sui/verify";
import { networkInfo, type Deployment } from "notyeti";
import { NotSponsored, vet } from "./sponsor.ts";

export const MAX_BUDGET = 60_000_000n;

/**
 * Checks a transaction the trader has already signed, adds the sponsor's
 * signature and sends it. The co-signed bytes never leave this function, so
 * nobody can collect them and spend them later.
 */
export async function pay(o: {
  client: SuiGrpcClient; deployment: Deployment; sponsor: Signer; bytes: Uint8Array<ArrayBuffer>; signature: string;
}): Promise<{ digest: string }> {
  const { client, bytes, signature } = o;
  const { chain, epoch } = await networkInfo(client);
  const { sender } = vet(bytes, {
    deployment: o.deployment, sponsor: o.sponsor.toSuiAddress(), maxBudget: MAX_BUDGET, chain, epoch,
  });
  if (!(await isValidTransactionSignature(bytes, signature, { client, address: sender }).catch(() => false))) {
    throw new NotSponsored("The trader's signature doesn't match");
  }
  const own = await o.sponsor.signTransaction(bytes);
  const result = await client.core.executeTransaction({ transaction: bytes, signatures: [signature, own.signature] });
  return { digest: (result.Transaction ?? result.FailedTransaction).digest };
}
