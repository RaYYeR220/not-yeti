import type { ClientWithCoreApi } from "@mysten/sui/client";
import type { PasskeyProvider } from "@mysten/sui/keypairs/passkey";
import { Transaction } from "@mysten/sui/transactions";
import {
  ReadonlyWalletAccount, StandardConnect, StandardDisconnect, StandardEvents, SuiSignPersonalMessage, SuiSignTransaction,
  type IdentifierString, type StandardConnectFeature, type StandardDisconnectFeature, type StandardEventsFeature,
  type StandardEventsListeners, type SuiSignPersonalMessageFeature, type SuiSignTransactionFeature, type Wallet,
} from "@mysten/wallet-standard";
import { createPasskey, findPasskey, restore, save, type Passkey } from "./passkey.ts";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const KEY = "not-yeti:passkey";

export interface PasskeyWalletOptions {
  clients: ClientWithCoreApi[];
  provider: PasskeyProvider;
  store: Store;
  hasIgloo(address: string): Promise<boolean>;
}

/**
 * A wallet that is just a passkey: Face ID, Windows Hello or a fingerprint. It
 * registers like any other Sui wallet, so the rest of the app can't tell them apart.
 */
export class PasskeyWallet implements Wallet {
  readonly version = "1.0.0" as const;
  readonly name = "Passkey";
  readonly icon = ICON;
  readonly chains: IdentifierString[];
  #o: PasskeyWalletOptions;
  #passkey: Passkey | null;
  #listeners = new Set<StandardEventsListeners["change"]>();

  constructor(o: PasskeyWalletOptions) {
    this.#o = o;
    this.chains = o.clients.map((c) => `sui:${c.network}` as const);
    this.#passkey = restore(o.store.getItem(KEY), o.provider);
  }

  /** Call these from a click, then connect as with any wallet. */
  async create() { this.#use(await createPasskey(this.#o.provider)); }
  async find() { this.#use(await findPasskey(this.#o.provider, this.#o.hasIgloo)); }

  /** Null until there is a passkey. False means it lives on this device only. */
  get synced(): boolean | null { return this.#passkey && this.#passkey.synced; }

  get accounts() {
    if (!this.#passkey) return [];
    const key = this.#passkey.signer.getPublicKey();
    return [new ReadonlyWalletAccount({
      address: key.toSuiAddress(), publicKey: key.toSuiBytes(), chains: this.chains,
      features: [SuiSignTransaction, SuiSignPersonalMessage],
    })];
  }

  get features(): StandardConnectFeature & StandardDisconnectFeature & StandardEventsFeature & SuiSignTransactionFeature & SuiSignPersonalMessageFeature {
    return {
      [StandardConnect]: { version: "1.0.0", connect: async () => ({ accounts: this.accounts }) },
      [StandardDisconnect]: { version: "1.0.0", disconnect: async () => this.#use(null) },
      [StandardEvents]: {
        version: "1.0.0",
        on: (_event, listener) => {
          this.#listeners.add(listener);
          return () => this.#listeners.delete(listener);
        },
      },
      [SuiSignTransaction]: {
        version: "2.0.0",
        signTransaction: async ({ transaction, chain, signal }) => {
          signal?.throwIfAborted();
          const client = this.#o.clients.find((c) => `sui:${c.network}` === chain);
          if (!client) throw new Error(`This passkey isn't set up for ${chain}`);
          const bytes = await Transaction.from(await transaction.toJSON()).build({ client });
          return this.#signer().signTransaction(bytes);
        },
      },
      [SuiSignPersonalMessage]: {
        version: "1.1.0",
        signPersonalMessage: async ({ message }) => this.#signer().signPersonalMessage(message),
      },
    };
  }

  #signer() {
    if (!this.#passkey) throw new Error("Sign in with your passkey first");
    return this.#passkey.signer;
  }

  #use(passkey: Passkey | null) {
    this.#passkey = passkey;
    if (passkey) this.#o.store.setItem(KEY, save(passkey));
    else this.#o.store.removeItem(KEY);
    for (const tell of this.#listeners) tell({ accounts: this.accounts });
  }
}

const ICON = `data:image/svg+xml;base64,${btoa(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" fill="none" stroke="#16130f" stroke-width="2" stroke-linecap="round"><path d="M4 10V7a3 3 0 0 1 3-3h3M22 4h3a3 3 0 0 1 3 3v3M28 22v3a3 3 0 0 1-3 3h-3M10 28H7a3 3 0 0 1-3-3v-3M11 12v2M21 12v2M16 12v5h-1M11.500 21c2.700 2.300 6.300 2.300 9 0"/></svg>',
)}` as const;
