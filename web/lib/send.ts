import type { ClientWithCoreApi } from "@mysten/sui/client";
import { Transaction } from "@mysten/sui/transactions";
import { prepare, refusal, refusalFrom } from "notyeti";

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

/** The firewall counts requests per visitor and answers without us. */
export const TOO_MANY = "That's a lot at once. Try again in ten minutes";

export interface Sender {
  client: ClientWithCoreApi;
  address: string;
  sign(transaction: Transaction): Promise<{ bytes: string; signature: string }>;
  fetch?: typeof fetch;
}

/** Signs with the trader's wallet and lets the sponsor pay. The trader needs no SUI at all. */
export async function send(s: Sender, build: (tx: Transaction) => void, { anyway = false } = {}): Promise<Sent> {
  const ask = s.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const { sponsor } = await answer<{ sponsor: string }>(await ask("/api/sponsor"));
  const tx = new Transaction();
  build(tx);
  const bytes = await prepare(s.client, tx, { sender: s.address, sponsor, anyway }).catch((error) => {
    const no = refusalFrom(error);
    throw no ? new Refusal(no.message, no.code, null) : error;
  });
  const signed = await s.sign(Transaction.from(bytes));
  const { digest } = await answer<Sent>(await ask("/api/sponsor", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ transaction: signed.bytes, signature: signed.signature }),
  }));
  const result = await s.client.core.waitForTransaction({ digest, include: { effects: true } });
  if (result.$kind === "FailedTransaction") {
    const { error } = result.FailedTransaction.status;
    const no = error ? refusal(error) : { message: "This transaction failed", code: null };
    throw new Refusal(no.message, no.code, digest);
  }
  return { digest };
}

async function answer<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (response.status === 429 && !body) throw new Error(TOO_MANY);
  if (!response.ok || !body) throw new Error(body?.error ?? "The server didn't answer. Nothing was sent.");
  return body;
}
