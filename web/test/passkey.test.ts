import assert from "node:assert/strict";
import { test } from "node:test";
import type { ClientWithCoreApi } from "@mysten/sui/client";
import type { PasskeyProvider } from "@mysten/sui/keypairs/passkey";
import { verifyPersonalMessageSignature } from "@mysten/sui/verify";
import { StandardConnect, StandardDisconnect, StandardEvents, SuiSignPersonalMessage } from "@mysten/wallet-standard";
import { createPasskey, findPasskey, restore, save } from "../lib/passkey.ts";
import { PasskeyWallet } from "../lib/passkey-wallet.ts";

const sha256 = async (data: Uint8Array<ArrayBuffer>) => new Uint8Array(await crypto.subtle.digest("SHA-256", data));
const P256 = { name: "ECDSA", namedCurve: "P-256", hash: "SHA-256" };

/** A phone in software: keeps real P-256 keys and answers the way a browser does. */
function phone({ synced = true as boolean | "maybe later" } = {}) {
  const keys: { id: Uint8Array<ArrayBuffer>; pair: CryptoKeyPair }[] = [];
  const asked: (Uint8Array | undefined)[] = [];
  const authData = async () => {
    const data = new Uint8Array(37);
    data.set(await sha256(new TextEncoder().encode("localhost")));
    data[32] = synced === true ? 0x1d : synced ? 0x0d : 0x05;
    return data;
  };
  let picks = 0;
  const provider = {
    async create() {
      const pair = await crypto.subtle.generateKey(P256, true, ["sign", "verify"]) as CryptoKeyPair;
      const id = crypto.getRandomValues(new Uint8Array(16));
      keys.push({ id, pair });
      picks = keys.length - 1;
      const [spki, data] = [await crypto.subtle.exportKey("spki", pair.publicKey), await authData()];
      return { rawId: id.buffer, response: { getPublicKey: () => spki, getAuthenticatorData: () => data.buffer } };
    },
    async get(challenge: Uint8Array, id?: Uint8Array) {
      asked.push(id);
      const key = id ? keys.find((k) => Buffer.from(k.id).equals(Buffer.from(id)))! : keys[picks]!;
      const authenticatorData = await authData();
      const clientDataJSON = new TextEncoder().encode(JSON.stringify({
        type: "webauthn.get", challenge: Buffer.from(challenge).toString("base64url"), origin: "http://localhost:3300", crossOrigin: false,
      }));
      const signed = new Uint8Array([...authenticatorData, ...await sha256(clientDataJSON)]);
      const raw = new Uint8Array(await crypto.subtle.sign(P256, key.pair.privateKey, signed));
      return { rawId: key.id.buffer, response: { authenticatorData: authenticatorData.buffer, clientDataJSON: clientDataJSON.buffer, signature: der(raw).buffer } };
    },
  } as unknown as PasskeyProvider;
  return { provider, asked, pick: (i: number) => { picks = i; } };
}

/** WebCrypto gives r and s side by side, passkeys wrap them in DER. */
function der(raw: Uint8Array) {
  const int = (n: Uint8Array) => {
    let i = 0;
    while (i < n.length - 1 && n[i] === 0) i++;
    const body = n[i]! & 0x80 ? [0, ...n.slice(i)] : [...n.slice(i)];
    return [2, body.length, ...body];
  };
  const both = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
  return new Uint8Array([0x30, both.length, ...both]);
}

const message = new TextEncoder().encode("hello");
const nobody = async () => false;
/** Without a client the library checks the signature right here. */
const offline = {} as { client: ClientWithCoreApi };

test("a new passkey signs messages Sui accepts", async () => {
  const { signer, synced } = await createPasskey(phone().provider);
  const { signature } = await signer.signPersonalMessage(message);
  const key = await verifyPersonalMessageSignature(message, signature, offline);
  assert.equal(key.toSuiAddress(), signer.toSuiAddress());
  assert.equal(synced, true);
});

test("knows when a passkey is stuck on one device", async () => {
  assert.equal((await createPasskey(phone({ synced: false }).provider)).synced, false);
  assert.equal((await createPasskey(phone({ synced: "maybe later" }).provider)).synced, false);
});

test("finds an owner with one signature", async () => {
  const p = phone();
  const { signer } = await createPasskey(p.provider);
  const found = await findPasskey(p.provider, async (address) => address === signer.toSuiAddress());
  assert.equal(found.signer.toSuiAddress(), signer.toSuiAddress());
  assert.equal(p.asked.length, 1);
  assert.deepEqual(found.signer.getCredentialId(), signer.getCredentialId());
});

test("without an igloo it takes a second signature from the same passkey", async () => {
  const p = phone();
  const first = await createPasskey(p.provider);
  await createPasskey(p.provider);
  p.pick(0);
  const found = await findPasskey(p.provider, nobody);
  assert.equal(found.signer.toSuiAddress(), first.signer.toSuiAddress());
  assert.deepEqual(p.asked, [undefined, first.signer.getCredentialId()]);
});

test("a node that's down doesn't lock anyone out", async () => {
  const p = phone();
  const { signer } = await createPasskey(p.provider);
  const found = await findPasskey(p.provider, async () => { throw new Error("offline"); });
  assert.equal(found.signer.toSuiAddress(), signer.toSuiAddress());
});

test("survives a reload, and shrugs at a damaged save", async () => {
  const p = phone();
  const made = await createPasskey(p.provider);
  const back = restore(save(made), p.provider)!;
  assert.equal(back.signer.toSuiAddress(), made.signer.toSuiAddress());
  assert.equal(back.synced, true);
  assert.equal(restore("{oops", p.provider), null);
  assert.equal(restore(null, p.provider), null);
});

test("works as a wallet: create, reconnect, sign, forget", async () => {
  const p = phone();
  const kept = new Map<string, string>();
  const store = {
    getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k),
  };
  const options = { clients: [{ network: "testnet" } as ClientWithCoreApi], provider: p.provider, store, hasIgloo: nobody };
  const wallet = new PasskeyWallet(options);
  assert.deepEqual([wallet.accounts.length, wallet.synced], [0, null]);

  const changes: number[] = [];
  wallet.features[StandardEvents].on("change", ({ accounts }) => changes.push(accounts!.length));
  await wallet.create();
  const address = wallet.accounts[0]!.address;

  const reloaded = new PasskeyWallet(options);
  const { accounts: [account] } = await reloaded.features[StandardConnect].connect({ silent: true });
  assert.equal(account!.address, address);
  const { signature } = await reloaded.features[SuiSignPersonalMessage].signPersonalMessage({ message, account: account! });
  assert.equal((await verifyPersonalMessageSignature(message, signature, offline)).toSuiAddress(), address);

  await wallet.features[StandardDisconnect].disconnect();
  assert.deepEqual([wallet.accounts.length, kept.size, changes], [0, 0, [1, 0]]);
  await assert.rejects(async () => wallet.features[SuiSignPersonalMessage].signPersonalMessage({ message, account: account! }), /Sign in/);
});
