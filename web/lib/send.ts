import type { ClientWithCoreApi } from "@mysten/sui/client";
import { Transaction } from "@mysten/sui/transactions";
import { fromBase64 } from "@mysten/sui/utils";
import { Busy, land, prepare, refusalFrom, relay, type Deployment } from "notyeti";

export interface Sent { digest: string }

/** The contract said no. With a digest it said so on the chain, where anyone can look it up. */
export class Refusal extends Error {
  readonly code: string | null;
  readonly digest: string | null;
  constructor(message: string, code: string | null, digest: string | null) {
    super(message);
    this.code = code;
    this.digest = digest;
  }
}

export interface Sender {
  client: ClientWithCoreApi;
  network: Deployment["network"];
  address: string;
  sign(transaction: Transaction): Promise<{ bytes: string; signature: string }>;
  fetch?: typeof fetch;
}

export interface How {
  /** Send it even if the contract is going to refuse. */
  anyway?: boolean;
  /** The trader pays the gas. That also happens by itself when the sponsor can't. */
  alone?: boolean;
}

/** `alone` tells the builder who pays: only traders who pay for themselves can spend the coin the gas comes from. */
export type Build = (tx: Transaction, alone: boolean) => void;

/** Less than this at the trader's address isn't worth trying to pay gas with. */
const GAS = 20_000_000n;
const canPay = async (s: Sender) =>
  BigInt((await s.client.core.getBalance({ owner: s.address }).catch(() => null))?.balance.balance ?? 0) >= GAS;

/**
 * Signs with the trader's wallet and lets the sponsor pay, so the trader needs no
 * SUI at all. Whatever is wrong with the sponsor, a trader with some SUI can do
 * the same without us.
 */
export async function send(s: Sender, build: Build, how: How = {}): Promise<Sent> {
  const sponsor = how.alone ? null : await whoPays(s);
  if (sponsor) {
    try { return await attempt(s, build, how, sponsor); } catch (error) {
      if (!(error instanceof Busy) || !(await canPay(s))) throw error;
    }
  }
  return attempt(s, build, how, null);
}

const door = (s: Sender) => `/api/sponsor?network=${s.network}`;

/** The sponsor's address, or null if it can't pay or doesn't answer. */
async function whoPays(s: Sender): Promise<string | null> {
  const body = await (s.fetch ?? fetch)(door(s)).then((r) => r.ok ? r.json() : null).catch(() => null) as { sponsor?: string } | null;
  return body?.sponsor ?? null;
}

async function attempt(s: Sender, build: Build, { anyway = false }: How, sponsor: string | null): Promise<Sent> {
  const tx = new Transaction();
  build(tx, !sponsor);
  const ready = await prepare(s.client, tx, { sender: s.address, sponsor: sponsor ?? undefined, anyway }).catch(async (error) => {
    const no = refusalFrom(error);
    if (no) throw new Refusal(no.message, no.code, null);
    throw sponsor || await canPay(s) ? error : new Error("This needs a little SUI for gas. We can't pay it right now, and there isn't enough at your address");
  });
  const signed = await s.sign(Transaction.from(ready)), bytes = fromBase64(signed.bytes);
  const { digest, refused } = await land(s.client, bytes, sponsor
    ? () => relay(door(s), signed, s.fetch)
    : () => s.client.core.executeTransaction({ transaction: bytes, signatures: [signed.signature] }));
  if (refused) throw new Refusal(refused.message, refused.code, digest);
  return { digest };
}
