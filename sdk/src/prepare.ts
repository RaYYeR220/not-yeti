import type { ClientWithCoreApi } from "@mysten/sui/client";
import { Inputs, Transaction } from "@mysten/sui/transactions";
import { normalizeSuiAddress } from "@mysten/sui/utils";

export interface PrepareOptions {
  sender: string;
  /** Address that pays the gas from its balance. Leave out if the sender pays. */
  sponsor?: string;
  /**
   * Send it even if it's going to be refused. Normally the client tries the
   * transaction first and stops there; this way the refusal lands on the chain
   * and leaves a digest anyone can look up.
   */
  anyway?: boolean;
}

const READ_ONLY = new Set(["0x6", "0x8"].map((id) => normalizeSuiAddress(id)));

/** Enough for the contract to say no, too little to store much. */
export const refusalBudget = (gasPrice: bigint) => gasPrice * 10_000n;

interface NetworkInfo { chain: string; epoch: number; gasPrice: bigint }
const known = new WeakMap<ClientWithCoreApi, { until: number; info: Promise<NetworkInfo> }>();

/** Network id, epoch and gas price. Remembered for a minute, because epochs last a day. */
export function networkInfo(client: ClientWithCoreApi): Promise<NetworkInfo> {
  const cached = known.get(client);
  if (cached && cached.until > Date.now()) return cached.info;
  const info = Promise.all([client.core.getChainIdentifier(), client.core.getCurrentSystemState()])
    .then(([{ chainIdentifier }, { systemState }]) => ({
      chain: chainIdentifier, epoch: Number(systemState.epoch), gasPrice: BigInt(systemState.referenceGasPrice),
    }));
  known.set(client, { until: Date.now() + 60_000, info });
  info.catch(() => known.delete(client));
  return info;
}

/** Turns a transaction into bytes that are ready to sign. */
export async function prepare(client: ClientWithCoreApi, tx: Transaction, o: PrepareOptions): Promise<Uint8Array<ArrayBuffer>> {
  const ready = o.anyway ? await fillObjects(client, tx) : tx;
  ready.setSender(o.sender);
  if (o.sponsor) {
    ready.setGasOwner(o.sponsor);
    ready.setGasPayment([]);
  }
  if (o.anyway) await fillGas(client, ready, o);
  return ready.build({ client }) as Promise<Uint8Array<ArrayBuffer>>;
}

async function fillObjects(client: ClientWithCoreApi, tx: Transaction): Promise<Transaction> {
  const data = tx.getData();
  const ids = data.inputs.flatMap((i) => (i.$kind === "UnresolvedObject" ? [i.UnresolvedObject.objectId] : []));
  const { objects } = await client.core.getObjects({ objectIds: ids });
  const found = new Map(objects.map((o) => {
    if (o instanceof Error) throw o;
    return [o.objectId, o] as const;
  }));
  data.inputs = data.inputs.map((input) => {
    if (input.$kind !== "UnresolvedObject") return input;
    const o = found.get(normalizeSuiAddress(input.UnresolvedObject.objectId))!;
    const since = o.owner.$kind === "Shared" ? o.owner.Shared.initialSharedVersion
      : o.owner.$kind === "ConsensusAddressOwner" ? o.owner.ConsensusAddressOwner.startVersion : null;
    return since === null
      ? Inputs.ObjectRef({ objectId: o.objectId, version: o.version, digest: o.digest })
      : Inputs.SharedObjectRef({ objectId: o.objectId, initialSharedVersion: since, mutable: !READ_ONLY.has(o.objectId) });
  });
  return Transaction.from(JSON.stringify(data));
}

async function fillGas(client: ClientWithCoreApi, tx: Transaction, o: PrepareOptions) {
  const { chain, epoch, gasPrice } = await networkInfo(client);
  tx.setGasPrice(gasPrice);
  tx.setGasBudget(refusalBudget(gasPrice));
  const coins = o.sponsor ? [] : (await client.core.listCoins({ owner: o.sender })).objects;
  tx.setGasPayment(coins.map((c) => ({ objectId: c.objectId, version: c.version, digest: c.digest })));
  // No coins: the gas comes from the payer's balance, and such a transaction has to expire.
  if (!coins.length) tx.setExpiration({ ValidDuring: {
    minEpoch: epoch, maxEpoch: epoch + 1, minTimestamp: null, maxTimestamp: null, chain,
    nonce: crypto.getRandomValues(new Uint32Array(1))[0]!,
  } });
}
