import { SealClient, SessionKey } from "@mysten/seal";
import { bcs } from "@mysten/sui/bcs";
import type { ClientWithCoreApi } from "@mysten/sui/client";
import { Transaction } from "@mysten/sui/transactions";
import { fromBase64, normalizeSuiAddress, toBase64 } from "@mysten/sui/utils";
import type { DiaryConfig } from "./deployment.ts";
import type { Reason } from "./rules.ts";

/** What a trader writes down about one trade. Only they can read it back. */
export interface Entry {
  /** The trade in a few words, like "100 PLAY into SNOW". */
  trade: string;
  reasons: Reason[];
  /** How it ended. */
  ending: "waiting" | "bought" | "cancelled" | "calm";
  note: string;
  /** What was said to Lofi, if the trader wants to keep it. */
  talk?: { who: "trader" | "lofi"; text: string }[];
}

/** Where a page is. This part is public; the text isn't. */
export interface Page {
  id: string;
  blobId: string;
  /** Walrus epoch the storage is paid until. After that the text is gone. */
  untilEpoch: number;
  writtenAt: number;
}

const PageBcs = bcs.struct("Page", { id: bcs.Address, blob: bcs.u256(), until_epoch: bcs.u32(), at: bcs.u64() });
const BLOCK = 1_024;

/** Text is padded to full kilobytes, so its size says little about what's inside. */
export function encodeEntry(entry: Entry): Uint8Array<ArrayBuffer> {
  const text = new TextEncoder().encode(JSON.stringify(entry));
  const out = new Uint8Array(Math.ceil(text.length / BLOCK) * BLOCK).fill(32); // spaces: still valid JSON
  out.set(text);
  return out;
}
export const decodeEntry = (bytes: Uint8Array): Entry => JSON.parse(new TextDecoder().decode(bytes));

/** Walrus writes blob ids as text, the chain stores them as a number. */
export const blobToNumber = (blobId: string): bigint =>
  BigInt(bcs.u256().parse(fromBase64(blobId.replaceAll("-", "+").replaceAll("_", "/") + "=")));
export const numberToBlob = (blob: bigint | string): string =>
  toBase64(bcs.u256().serialize(blob).toBytes()).replaceAll("+", "-").replaceAll("/", "_").replace("=", "");

/** Encrypts with Seal, stores on Walrus, keeps the address of every page on Sui. */
export class Diary {
  readonly config: DiaryConfig;
  readonly #client: ClientWithCoreApi;
  /** A Seal client remembers the keys it was given, so every session gets its own. */
  readonly #opened = new WeakMap<SessionKey, SealClient>();
  readonly #fetch: typeof fetch;

  constructor(client: ClientWithCoreApi, config: DiaryConfig, o: { fetch?: typeof fetch } = {}) {
    this.config = config;
    this.#client = client;
    this.#fetch = o.fetch ?? ((...args) => fetch(...args));
  }

  #seal() {
    return new SealClient({ suiClient: this.#client, serverConfigs: this.config.servers, verifyKeyServers: false });
  }

  /** Encrypts an entry in the browser and uploads it. The transaction from `keep` makes it findable. */
  async upload(owner: string, entry: Entry): Promise<{ blobId: string; untilEpoch: number }> {
    const { encryptedObject } = await this.#seal().encrypt({
      threshold: this.config.threshold, packageId: this.config.package, id: normalizeSuiAddress(owner), data: encodeEntry(entry),
    });
    const { publisher, epochs } = this.config;
    // The storage itself is handed to the owner, who can extend or delete it.
    const url = `${publisher}/v1/blobs?epochs=${epochs}&send_object_to=${normalizeSuiAddress(owner)}`;
    const response = await this.#fetch(url, { method: "PUT", body: encryptedObject, signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`Walrus didn't take the page (${response.status})`);
    const { newlyCreated: made, alreadyCertified: had } = await response.json();
    return made
      ? { blobId: made.blobObject.blobId, untilEpoch: made.blobObject.storage.endEpoch }
      : { blobId: had.blobId, untilEpoch: had.endEpoch };
  }

  keep(tx: Transaction, page: { blobId: string; untilEpoch: number }) {
    tx.moveCall({
      target: `${this.config.package}::diary::write`,
      arguments: [tx.pure.u256(blobToNumber(page.blobId)), tx.pure.u32(page.untilEpoch), tx.object.clock()],
    });
  }

  tearOut(tx: Transaction, pageId: string) {
    tx.moveCall({ target: `${this.config.package}::diary::tear_out`, arguments: [tx.object(pageId)] });
  }

  /** All pages of one owner, newest first. */
  async pages(owner: string): Promise<Page[]> {
    const pages: Page[] = [];
    for (let cursor: string | null = null; ;) {
      const batch: Awaited<ReturnType<typeof this.list>> = await this.list(owner, cursor);
      for (const o of batch.objects) {
        const p = PageBcs.parse(o.content);
        pages.push({ id: p.id, blobId: numberToBlob(p.blob), untilEpoch: p.until_epoch, writtenAt: Number(p.at) });
      }
      if (!batch.hasNextPage) return pages.sort((a, b) => b.writtenAt - a.writtenAt);
      cursor = batch.cursor;
    }
  }
  private list(owner: string, cursor: string | null) {
    return this.#client.core.listOwnedObjects({ owner, type: `${this.config.package}::diary::Page`, cursor, include: { content: true } });
  }

  /** The owner signs its message once, and can read for half an hour. */
  unlock(owner: string): Promise<SessionKey> {
    return SessionKey.create({ address: owner, packageId: this.config.package, ttlMin: 30, suiClient: this.#client });
  }

  async read(page: Page, key: SessionKey): Promise<Entry> {
    const response = await this.#fetch(`${this.config.aggregator}/v1/blobs/${page.blobId}`, { signal: AbortSignal.timeout(30_000) });
    if (response.status === 404) throw new Error("This page has faded: its storage ran out");
    if (!response.ok) throw new Error(`Walrus didn't return the page (${response.status})`);
    const data = new Uint8Array(await response.arrayBuffer());
    const seal = this.#opened.get(key) ?? this.#seal();
    this.#opened.set(key, seal);
    const txBytes = await this.approval(key.getAddress());
    // With somebody else's session the servers hand out the wrong keys, and the Seal client rejects with nothing at all.
    return decodeEntry(await seal.decrypt({ data, sessionKey: key, txBytes }).catch((error) => {
      throw error ?? new Error("Only the writer can read this page");
    }));
  }

  /** What the key servers run to decide whether this owner may read. */
  approval(owner: string): Promise<Uint8Array<ArrayBuffer>> {
    const tx = new Transaction();
    tx.moveCall({
      target: `${this.config.package}::diary::seal_approve`,
      arguments: [tx.pure.vector("u8", bcs.Address.serialize(owner).toBytes())],
    });
    return tx.build({ client: this.#client, onlyTransactionKind: true }) as Promise<Uint8Array<ArrayBuffer>>;
  }
}
