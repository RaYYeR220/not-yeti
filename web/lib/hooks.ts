"use client";
import { useCurrentAccount, useDAppKit } from "@mysten/dapp-kit-react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TOO_MANY, type IglooState, type Market } from "notyeti";
import { useEffect, useState } from "react";
import { network } from "./here.ts";
import { act, client, history, quoteType, reads } from "./kit.ts";
import { send, type Build, type How, type Sent } from "./send.ts";
import { TALK_MS, talkMessage } from "./talk.ts";

export const useOwner = () => useCurrentAccount()?.address ?? null;

/** Null: there is no igloo yet. Undefined: still loading. */
export function useIgloo(owner: string | null) {
  return useQuery({
    queryKey: ["igloo", owner], enabled: !!owner, refetchInterval: 10_000,
    queryFn: () => reads.igloo(owner!, quoteType),
  });
}

/** Coins at the trader's own address, not in the igloo yet. */
export const useOutside = (owner: string, coinType: string) => useQuery({
  queryKey: ["igloo", owner, "outside", coinType], refetchInterval: 10_000,
  queryFn: async () => BigInt((await client.core.getBalance({ owner, coinType })).balance.balance),
});

export const useBoards = () => useQuery({ queryKey: ["boards"], staleTime: Infinity, queryFn: () => reads.boards() });

/** Unfinished games, newest first. */
export const useGames = (owner: string | null) =>
  useQuery({ queryKey: ["games", owner], enabled: !!owner, queryFn: () => reads.sessions(owner!) });

/** The network's time, ticking. Countdowns must not depend on the computer's clock. */
export function useNow(everyMs = 1_000): number | null {
  const { data: ahead } = useQuery({
    queryKey: ["clock"], staleTime: 300_000,
    queryFn: async () => (await reads.now()) - Date.now(),
  });
  const now = useTick(everyMs);
  return ahead === undefined ? null : now + ahead;
}

/** This computer's time, looked at again every so often and whenever the page comes back into view. */
function useTick(everyMs: number): number {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const look = () => tick(Date.now()), timer = setInterval(look, everyMs);
    document.addEventListener("visibilitychange", look);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", look); };
  }, [everyMs]);
  return now;
}

/** A price older than this is no base for a trade. */
const FRESH_MS = 15_000;

/**
 * The price, plus the rules this buy would break. Asks again every few seconds.
 * `exact` is the answer to exactly what was asked, however old. `fresh` is the
 * same, but null unless it's from just now: only sign with that one.
 * `hold` stops asking while a trade is on its way. The chain may already count
 * it, and would judge the same buy as one more.
 */
export function useQuote(o: { market: Market; side: "buy" | "sell"; amount: bigint; igloo?: string; hold?: boolean }) {
  const amount = useSettled(o.amount, 300);
  // Hidden pages stop asking. The ticking makes sure nobody comes back to an old price that still looks new.
  const now = useTick(5_000);
  const { data, error, isPlaceholderData, dataUpdatedAt } = useQuery({
    queryKey: ["quote", o.market.pool, o.side, String(amount), o.igloo], enabled: amount > 0n && !o.hold, refetchInterval: 5_000,
    placeholderData: (last) => last, retry: 1,
    queryFn: () => reads.quote({ ...o, amount }),
  });
  const exact = !isPlaceholderData && amount === o.amount ? data ?? null : null;
  const fresh = !error && !o.hold && now - dataUpdatedAt < FRESH_MS;
  return { shown: data ?? null, exact, fresh: fresh ? exact : null, error };
}

/**
 * Sends one transaction, then refreshes everything it could have changed. `sent`
 * runs before the refresh: what it refreshes may be the very thing on screen.
 */
export function useSend() {
  const kit = useDAppKit(), owner = useOwner(), cache = useQueryClient();
  return useMutation<Sent, Error, How & { build: Build; sent?(): void }>({
    mutationFn: async ({ build, sent, ...how }) => {
      if (!owner) throw new Error("Sign in first");
      const done = await send({ client, network, address: owner, sign: (transaction) => kit.signTransaction({ transaction }) }, build, how);
      sent?.();
      return done;
    },
    onSettled: () => Promise.all(["igloo", "games", "quote", "past"].map((key) => cache.invalidateQueries({ queryKey: [key] }))),
  });
}

/** Everything that happened to an igloo, and what waiting did to every frozen buy. */
export function usePast(igloo: IglooState | null | undefined) {
  return useQuery({
    queryKey: ["past", igloo?.id], enabled: !!igloo, staleTime: 60_000,
    queryFn: async () => {
      const past = await history.entries(igloo!.id);
      return { ...past, verdicts: await history.verdicts(past.entries) };
    },
  });
}

export interface Line { who: "trader" | "lofi"; text: string; addedMinutes?: number; digest?: string | null }

/** Talks to Lofi about one frozen buy. The trader signs once, then it stays open for a while. */
export function useTalk(block: string) {
  const kit = useDAppKit(), owner = useOwner(), cache = useQueryClient();
  const [lines, setLines] = useState<Line[]>([]);
  const [pass, setPass] = useState<{ until: number; signature: string } | null>(null);
  const say = useMutation<void, Error, string>({
    mutationFn: async (text) => {
      let key = pass;
      if (!key || key.until < Date.now() + 10_000) {
        // A little short of the limit, in case this computer's clock runs ahead.
        const until = Date.now() + TALK_MS - 60_000;
        const { signature } = await kit.signPersonalMessage({ message: new TextEncoder().encode(talkMessage(block, until)) });
        setPass(key = { until, signature });
      }
      const before = lines;
      setLines([...before, { who: "trader", text }]);
      const response = await fetch(`/api/lofi?network=${network}`, {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ owner, block, ...key, say: text, history: before.slice(-14).map(({ who, text }) => ({ who, text })) }),
      });
      const body = await response.json().catch(() => null);
      if (!response.ok) {
        setLines(before);
        throw new Error(body?.error ?? (response.status === 429 ? TOO_MANY : "Lofi didn't answer"));
      }
      setLines([...before, { who: "trader", text }, { who: "lofi", text: body.reply, addedMinutes: body.addedMinutes, digest: body.digest }]);
      if (body.addedMinutes) await cache.invalidateQueries({ queryKey: ["igloo"] });
    },
  });
  return { lines, say };
}

/** `value`, once it has stopped changing for `ms`. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, settle] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => settle(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

export { act };
