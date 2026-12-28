"use client";
import type { SessionKey } from "@mysten/seal";
import { useDAppKit } from "@mysten/dapp-kit-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { IglooState } from "notyeti";
import { Diary as Book, type Entry, type Page } from "notyeti/diary";
import { useState } from "react";
import { act, useOwner, usePast, useSend } from "../lib/hooks.ts";
import { client } from "../lib/kit.ts";
import { amount } from "../lib/words.ts";
import { Problem } from "./Problem.tsx";
import { Button } from "./ui.tsx";

const book = act.d.diary && new Book(client, act.d.diary);
/** Walrus counts storage in epochs. */
const EPOCH_DAYS = { testnet: 1, mainnet: 14 };
const ENDINGS = { confirmed: "bought", cancelled: "cancelled", waiting: "waiting" } as const;
const SAID: Record<Entry["ending"], string> = { bought: "bought after the wait", cancelled: "cancelled on ice", waiting: "still on ice", calm: "a calm trade" };
const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });

/** Notes to yourself: sealed in the browser, stored on Walrus, found through Sui. */
export function Diary({ igloo }: { igloo: IglooState }) {
  const owner = useOwner()!, kit = useDAppKit(), [key, setKey] = useState<SessionKey | null>(null);
  const { data: pages, error } = useQuery({ queryKey: ["diary", owner], enabled: !!book, queryFn: () => book!.pages(owner) });
  const unlock = useMutation({
    mutationFn: async () => {
      const fresh = await book!.unlock(owner);
      const { signature } = await kit.signPersonalMessage({ message: fresh.getPersonalMessage() });
      await fresh.setPersonalMessageSignature(signature);
      setKey(fresh);
    },
  });
  if (!book) return <section className="card"><h2>Diary</h2><p>The diary runs on testnet only for now. Writing to Walrus on mainnet needs WAL tokens, and we won&apos;t fake it.</p></section>;
  return (
    <>
      <Write igloo={igloo} />
      <section className="card pages" aria-label="Pages">
        <h2>Your pages</h2>
        {pages?.length === 0 && <p>Empty. The best time to write is right after a buy froze.</p>}
        {!!pages?.length && !key && (
          <div className="note">
            <p>{pages.length} {pages.length === 1 ? "page" : "pages"}, sealed. Only your key opens them, not ours.</p>
            <Button primary busy={unlock.isPending} onClick={() => unlock.mutate()}>Unlock for half an hour</Button>
          </div>
        )}
        {key && pages?.map((p) => <Sheet key={p.id} page={p} opener={key} />)}
        <Problem error={error ?? unlock.error} />
      </section>
    </>
  );
}

function Write({ igloo }: { igloo: IglooState }) {
  const owner = useOwner()!, cache = useQueryClient(), send = useSend(), { data: past } = usePast(igloo);
  const [about, setAbout] = useState(""), [note, setNote] = useState("");
  const frozen = (past?.verdicts ?? []).slice(0, 8).map((v) => {
    const { base, quote } = act.market(v.coinType);
    return { ...v, trade: `${amount(v.amount, quote.decimals)} ${quote.symbol} into ${base.symbol}` };
  });
  const save = useMutation({
    mutationFn: async () => {
      const v = frozen.find((f) => f.block === about);
      const page = await book!.upload(owner, {
        trade: v?.trade ?? "", reasons: v?.reasons ?? [], ending: v ? ENDINGS[v.outcome] : "calm", note: note.trim(),
      });
      await send.mutateAsync({ build: (tx) => book!.keep(tx, page) });
      await cache.invalidateQueries({ queryKey: ["diary"] });
    },
    onSuccess: () => setNote(""),
  });
  return (
    <form className="card write" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <h2>What was going on?</h2>
      <label><span>About</span>
        <select value={about} onChange={(e) => setAbout(e.target.value)}>
          <option value="">Just today</option>
          {frozen.map((f) => <option key={f.block} value={f.block}>{f.trade}, {SAID[ENDINGS[f.outcome]]}</option>)}
        </select>
      </label>
      <textarea value={note} maxLength={2_000} rows={4} aria-label="Your note" placeholder="I sold too early and wanted back in before it ran." onChange={(e) => setNote(e.target.value)} />
      <Button primary type="submit" busy={save.isPending} disabled={!note.trim()}>{save.isPending ? "Sealing it" : "Seal it"}</Button>
      <p className="fine">Encrypted before it leaves this browser. Walrus keeps it for about {act.d.diary!.epochs * EPOCH_DAYS[act.d.network]} days, then it fades.</p>
      <Problem error={save.error} />
    </form>
  );
}

function Sheet({ page, opener }: { page: Page; opener: SessionKey }) {
  const send = useSend(), cache = useQueryClient();
  const { data: entry, error } = useQuery({ queryKey: ["page", page.id], queryFn: () => book!.read(page, opener), staleTime: Infinity, gcTime: 0, retry: 1 });
  return (
    <article className="page">
      <header>
        <time>{day.format(page.writtenAt)}</time>
        <Button className="quiet" busy={send.isPending} onClick={() => send.mutate({ build: (tx) => book!.tearOut(tx, page.id) }, { onSuccess: () => cache.invalidateQueries({ queryKey: ["diary"] }) })}>Tear it out</Button>
      </header>
      {entry ? <>{entry.trade && <p className="fine">{entry.trade}, {SAID[entry.ending]}</p>}<p>{entry.note}</p></> : error ? null : <p className="fine">Opening.</p>}
      <Problem error={error ?? send.error} />
    </article>
  );
}
