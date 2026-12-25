import { test } from "node:test";
import assert from "node:assert/strict";
import { Transaction } from "@mysten/sui/transactions";
import type { ClientWithCoreApi } from "@mysten/sui/client";
import { blobToNumber, decodeEntry, Diary, encodeEntry, numberToBlob, type Entry } from "../src/diary.ts";

const id = (n: number) => `0x${n.toString(16).padStart(64, "0")}`;
const entry: Entry = { trade: "100 PLAY into SNOW", reasons: ["rebuy"], ending: "cancelled", note: "I was angry. Снег ❄" };
const config = {
  package: id(7), servers: [{ objectId: id(8), weight: 1 }], threshold: 1,
  publisher: "https://p.test", aggregator: "https://a.test", epochs: 53,
};

test("blob ids survive the trip to the chain and back", () => {
  // A real blob on Walrus testnet: object 0x6563cf194dc30f2ec57f5ac7ab64006d1ceb6d7db8e8eb15e97aa4e7ba8bd763
  const text = "7Cg5gMb09Iy0q9TPTxZvrOhrWF65bQOm9W8gmsBv1VI";
  const number = 37466763295011330419816920206807006047939472145115221473335292069079034702060n;
  assert.equal(blobToNumber(text), number);
  assert.equal(numberToBlob(number), text);
  assert.equal(numberToBlob(blobToNumber("A".repeat(43))), "A".repeat(43));
});

test("entries are padded to full kilobytes and read back the same", () => {
  assert.equal(encodeEntry(entry).length, 1_024);
  assert.equal(encodeEntry({ ...entry, note: "x".repeat(1_000) }).length, 2_048);
  assert.deepEqual(decodeEntry(encodeEntry(entry)), entry);
});

test("the approval only names the reader", async () => {
  const kind = await new Diary({} as ClientWithCoreApi, config).approval(id(0xa11));
  const { commands, inputs } = Transaction.fromKind(kind).getData();
  assert.equal(commands.length, 1);
  assert.equal(commands[0]!.MoveCall!.function, "seal_approve");
  assert.equal(inputs.length, 1);
});

test("a page that has faded says so", async () => {
  const diary = new Diary({} as ClientWithCoreApi, config, { fetch: async () => new Response("", { status: 404 }) });
  await assert.rejects(diary.read({ id: id(1), blobId: "x", untilEpoch: 1, writtenAt: 0 }, {} as never), /faded/);
});

test("collects pages from every batch, newest first", async () => {
  const page = (at: number) => {
    const bytes = new Uint8Array(76); // id 32, blob 32, epoch 4, time 8
    new DataView(bytes.buffer).setBigUint64(68, BigInt(at), true);
    return { content: bytes };
  };
  const core = { listOwnedObjects: async ({ cursor }: { cursor: string | null }) => cursor
    ? { objects: [page(30)], hasNextPage: false, cursor: null }
    : { objects: [page(10), page(20)], hasNextPage: true, cursor: "next" } };
  const pages = await new Diary({ core } as never, config).pages(id(1));
  assert.deepEqual(pages.map((p) => p.writtenAt), [30, 20, 10]);
});
