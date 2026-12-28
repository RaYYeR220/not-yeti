"use client";
import { useCurrentWallet, useDAppKit, useWallets } from "@mysten/dapp-kit-react";
import { coinWithBalance } from "@mysten/sui/transactions";
import { useMutation } from "@tanstack/react-query";
import { DEFAULT_RULES, type Rules } from "notyeti";
import Link from "next/link";
import { useState } from "react";
import { act, useOutside, useOwner, useSend } from "../lib/hooks.ts";
import { home } from "../lib/here.ts";
import { passkeys, quoteType } from "../lib/kit.ts";
import { closedByUser } from "../lib/passkey.ts";
import { amount, duration } from "../lib/words.ts";
import { AmountField, spare, useAmount } from "./Amount.tsx";
import { Lofi } from "./Lofi.tsx";
import { Problem } from "./Problem.tsx";
import { Button } from "./ui.tsx";

export function SignIn() {
  const kit = useDAppKit(), wallets = useWallets();
  const others = wallets.filter((w) => w.name !== passkeys.name);
  const enter = useMutation<void, Error, string>({
    mutationFn: async (how) => {
      if (how === "create") await passkeys.create();
      if (how === "find") await passkeys.find();
      const wallet = wallets.find((w) => w.name === (how === "create" || how === "find" ? passkeys.name : how));
      if (!wallet) throw new Error("That wallet isn't here any more");
      await kit.connectWallet({ wallet });
    },
  });
  return (
    <div className="door"><Lofi awake={false} />
    <section className="card">
      <h1>Come in from the cold</h1>
      <p>Your face, fingerprint or PIN is the key. {act.d.tap ? "No seed phrase, no SUI needed, we pay the gas." : "No seed phrase. You trade your own SUI for real LOFI, and we pay the gas."}</p>
      <div className="stack">
        <Button primary busy={enter.isPending} onClick={() => enter.mutate("create")}>Create a passkey</Button>
        <Button busy={enter.isPending} onClick={() => enter.mutate("find")}>I already have one</Button>
      </div>
      {others.length > 0 && (
        <>
          <p className="fine">Or bring a Sui wallet</p>
          <div className="stack">
            {others.map((w) => <Button key={w.name} busy={enter.isPending} onClick={() => enter.mutate(w.name)}><img src={w.icon} alt="" width={20} height={20} />{w.name}</Button>)}
          </div>
        </>
      )}
      {enter.error && !closedByUser(enter.error) && <Problem error={enter.error} />}
    </section></div>
  );
}

export const TEMPERS: { name: string; line: string; rules: Rules }[] = [
  { name: "Easy", line: "Four buys an hour, five minutes on ice.", rules: { ...DEFAULT_RULES, rebuyWindowMs: 1_800_000, calmBuys: 4, oversizePct: 500, freezeMs: 300_000 } },
  { name: "Steady", line: "Two buys an hour, ten minutes on ice.", rules: DEFAULT_RULES },
  { name: "Strict", line: "One buy an hour, half an hour on ice.", rules: { ...DEFAULT_RULES, rebuyWindowMs: 14_400_000, calmBuys: 1, oversizePct: 200, freezeMs: 1_800_000, exitDelayMs: 21_600_000 } },
];

export function OpenIgloo() {
  const [pick, setPick] = useState(1), open = useSend();
  const { rules } = TEMPERS[pick]!, tap = act.d.tap;
  return (
    <div className="door"><Lofi awake={false} />
    <section className="card">
      <h1>Build your igloo</h1>
      <p>It holds your trading money on Sui, and it keeps the rules you pick now, while you're calm.</p>
      <div className="tempers" role="radiogroup" aria-label="How strict">
        {TEMPERS.map((t, i) => (
          <button key={t.name} type="button" role="radio" aria-checked={pick === i} onClick={() => setPick(i)}><b>{t.name}</b><span>{t.line}</span></button>
        ))}
      </div>
      <ul className="reasons">
        <li>Buying a coin back within {duration(rules.rebuyWindowMs)} of selling it at a loss gets frozen.</li>
        <li>So does a buy over {rules.oversizePct / 100} times your usual size.</li>
        <li>Taking money out takes {duration(rules.exitDelayMs)}. Selling is never held.</li>
      </ul>
      {tap ? (
        <>
          <Button primary busy={open.isPending} onClick={() => open.mutate({ build: (tx) => act.open(tx, { quoteType, rules, coin: act.drip(tx) }) })}>
            {open.isPending ? "Cutting the blocks" : "Open it with 1,000 PLAY"}
          </Button>
          <p className="fine">PLAY is practice money on Sui testnet. It's worth nothing, the rules are real.</p>
        </>
      ) : <FirstMoney rules={rules} open={open} />}
      <Problem error={open.error} />
    </section>
    <p className="fine"><Link href={`${home}/backup`}>I&apos;m the backup for somebody else&apos;s igloo</Link></p></div>
  );
}

/** Opening an igloo with your own money, or with none yet. */
function FirstMoney({ rules, open }: { rules: Rules; open: ReturnType<typeof useSend> }) {
  const owner = useOwner()!, wallet = useCurrentWallet(), coin = act.d.markets[0]!.quote, value = useAmount(coin), { size } = value;
  const { data: outside = 0n } = useOutside(owner, coin.type), most = spare(coin, outside);
  const [copied, setCopied] = useState(false);
  const enter = (put: bigint) => open.mutate({
    build: (tx, alone) => act.open(tx, { quoteType, rules, coin: put ? tx.add(coinWithBalance({ type: coin.type, balance: put, useGasCoin: alone })) : undefined }),
  });
  return (
    <>
      {most > 0n
        ? <AmountField label="From your address" coin={coin} most={most} value={value} onEdit={() => open.reset()} />
        : (
          <div className="note">
            <p>{outside > 0n
              ? `${amount(outside, coin.decimals)} ${coin.symbol} is here. 0.1 ${coin.symbol} stays at your address for gas, so send a little more to trade.`
              : `To trade, send ${coin.symbol} to your address. It shows up here.`}</p>
            {wallet?.name === passkeys.name && passkeys.synced === false && <p className="problem">Your passkey lives on this device only. If the device is gone, so is the money at this address.</p>}
            <code className="address">{owner}</code>
            <Button onClick={() => navigator.clipboard.writeText(owner).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1_500); })}>{copied ? "Copied" : "Copy the address"}</Button>
          </div>
        )}
      {most > 0n && (
        <Button primary busy={open.isPending} disabled={!size || size > most} onClick={() => enter(size)}>
          {open.isPending ? "Cutting the blocks" : size > most ? `Not that much ${coin.symbol} here` : size ? `Open it with ${amount(size, coin.decimals)} ${coin.symbol}` : "Open it"}
        </Button>
      )}
      <Button className="quiet" busy={open.isPending} onClick={() => enter(0n)}>Open it empty and fill it later</Button>
      <p className="fine">Start small. 0.1 {coin.symbol} always stays at your address for gas, in case we can't pay.</p>
    </>
  );
}
