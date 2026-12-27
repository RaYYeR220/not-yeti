import type { ClientWithCoreApi } from "@mysten/sui/client";
import { TransactionDataBuilder } from "@mysten/sui/transactions";
import { refusal, type Refusal } from "./errors.ts";

/** Throw this from `hand` when the bytes certainly didn't reach the network. */
export class NotSent extends Error {}

/** It was signed and handed over, and nobody can say what became of it. */
export class Unsure extends Error {
  readonly digest: string;
  constructor(digest: string) {
    super("No answer from Sui. This may have gone through, so look it up before you try again");
    this.digest = digest;
  }
}

/** How long to look for a transaction, in milliseconds: when we know it was sent, and when we don't. */
const PATIENCE = { sent: 60_000, lost: 15_000 };

/**
 * Hands signed bytes over with `hand` and waits for what the chain says. A lost
 * answer isn't a lost transaction, and whoever starts over trades twice. But the
 * same bytes can only happen once, so it's safe to hand them over again and to
 * look them up by their digest.
 */
export async function land(
  client: ClientWithCoreApi, bytes: Uint8Array, hand: () => Promise<unknown>, patience = PATIENCE,
): Promise<{ digest: string; refused: Refusal | null }> {
  const digest = TransactionDataBuilder.getDigestFromBytes(bytes);
  let lost = false;
  for (let tries = 0; tries < 2; tries++) {
    try {
      await hand();
      lost = false;
      break;
    } catch (error) {
      if (error instanceof NotSent && !lost) throw error;
      lost = true;
    }
  }
  const result = await client.core.waitForTransaction({ digest, timeout: lost ? patience.lost : patience.sent }).catch(() => null);
  if (!result) throw new Unsure(digest);
  if (result.$kind === "Transaction") return { digest, refused: null };
  const { error } = result.FailedTransaction.status;
  return { digest, refused: error ? refusal(error) : { message: "This transaction failed", code: null, module: null } };
}

/** The sponsor can't pay right now, but the sender could. Nothing was sent. */
export class Busy extends NotSent {}

/** A site's firewall counts requests per visitor, and answers without the site. */
export const TOO_MANY = "That's a lot at once. Try again in ten minutes";

/** Hands a signed transaction to a site that pays the gas. For `land`. */
export async function relay(url: string | URL, signed: { bytes: string; signature: string }, ask: typeof fetch = fetch): Promise<void> {
  const response = await ask(url, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ transaction: signed.bytes, signature: signed.signature }),
  });
  const body = await response.json().catch(() => null) as { digest?: string; error?: string; sent?: boolean } | null;
  if (response.ok && body?.digest) return;
  if (response.status === 429) throw new Busy(body?.error ?? TOO_MANY);
  if (body?.sent === false) throw new Busy(body.error);
  if (response.status >= 400 && response.status < 500) throw new NotSent(body?.error ?? "The site didn't take this. Nothing was sent");
  // Anything we can't read may have been sent.
  throw new Error("No answer");
}
