import {
  BrowserPasskeyProvider, findCommonPublicKey, PasskeyKeypair, type PasskeyProvider,
} from "@mysten/sui/keypairs/passkey";
import { fromBase64, toBase64 } from "@mysten/sui/utils";

export interface Passkey {
  signer: PasskeyKeypair;
  /** Copied to the owner's other devices by iCloud, Google or a password manager. If not, losing this device loses the key. */
  synced: boolean;
}

export const browserPasskeys = (): PasskeyProvider => {
  const day = new Date().toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
  return new BrowserPasskeyProvider("Not Yeti", {
    user: { name: `Not Yeti, ${day}`, displayName: "Not Yeti" },
    // The library asks for a separate security key unless told otherwise. We take any passkey, this device first.
    authenticatorSelection: { authenticatorAttachment: undefined, residentKey: "required", userVerification: "required" },
    hints: ["client-device"],
  } as ConstructorParameters<typeof BrowserPasskeyProvider>[1]);
};

export async function createPasskey(provider: PasskeyProvider): Promise<Passkey> {
  const w = watch(provider);
  const signer = await PasskeyKeypair.getPasskeyInstance(w.provider);
  return { signer, synced: w.last.synced };
}

/**
 * Finds the key behind a passkey made earlier, maybe on another device. A passkey
 * never says its public key, but a signature narrows it down to two. If one of those
 * has an igloo we're done; otherwise a second signature settles it.
 */
export async function findPasskey(provider: PasskeyProvider, hasIgloo: (address: string) => Promise<boolean>): Promise<Passkey> {
  const w = watch(provider);
  const ask = () => PasskeyKeypair.signAndRecover(w.provider, crypto.getRandomValues(new Uint8Array(32)));
  const keys = await ask();
  const homes = await Promise.all(keys.map((k) => hasIgloo(k.toSuiAddress()).catch(() => false)));
  const known = keys.filter((_, i) => homes[i]);
  const key = known.length === 1 ? known[0]! : findCommonPublicKey(keys, await ask());
  return { signer: new PasskeyKeypair(key.toRawBytes(), provider, w.last.id), synced: w.last.synced };
}

/** Remembers which passkey answered, and makes sure the next question goes to the same one. */
function watch(provider: PasskeyProvider) {
  const last = { id: undefined as Uint8Array | undefined, synced: false };
  const note = (rawId: ArrayBuffer, authenticatorData: ArrayBuffer) => {
    last.id = new Uint8Array(rawId);
    // Byte 32 holds the flags: 0x08 means it may be copied, 0x10 that it already is. Only a copy helps.
    last.synced = (new Uint8Array(authenticatorData)[32]! & 0x10) !== 0;
  };
  const wrapped: PasskeyProvider = {
    async create() {
      const made = await provider.create();
      note(made.rawId, made.response.getAuthenticatorData());
      return made;
    },
    async get(challenge, id) {
      const answer = await provider.get(challenge, id ?? last.id);
      note(answer.rawId, answer.response.authenticatorData);
      return answer;
    },
  };
  return { provider: wrapped, last };
}

// What stays in the browser. None of it is secret: the key itself never leaves the device's keychain.

export const save = ({ signer, synced }: Passkey): string => {
  const id = signer.getCredentialId();
  return JSON.stringify({ publicKey: toBase64(signer.getPublicKey().toRawBytes()), id: id && toBase64(id), synced });
};

export function restore(saved: string | null, provider: PasskeyProvider): Passkey | null {
  if (!saved) return null;
  try {
    const { publicKey, id, synced } = JSON.parse(saved) as { publicKey: string; id?: string; synced: boolean };
    return { signer: new PasskeyKeypair(fromBase64(publicKey), provider, id ? fromBase64(id) : undefined), synced };
  } catch {
    return null;
  }
}

/** Browsers use one error for "cancelled", "timed out" and "no passkey here". */
export const closedByUser = (error: unknown) => error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "AbortError");
