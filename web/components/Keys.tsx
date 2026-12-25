"use client";
import { isValidSuiAddress, normalizeSuiAddress } from "@mysten/sui/utils";
import { useCurrentWallet } from "@mysten/dapp-kit-react";
import { formatAmount, type IglooState, type Market, parseAmount } from "notyeti";
import { useState } from "react";
import { act, useNow, useSend } from "../lib/hooks.ts";
import { explorer } from "../lib/deployment.ts";
import { passkeys, quoteType } from "../lib/kit.ts";
import { amount, countdown, duration, short } from "../lib/words.ts";
import { APPLY_WINDOW_MS } from "./Rules.tsx";
import { Button, Problem } from "./ui.tsx";

const address = (text: string) => {
  const value = text.trim();
  return /^0x[0-9a-f]{40,64}$/i.test(value) && isValidSuiAddress(normalizeSuiAddress(value)) ? normalizeSuiAddress(value) : null;
};

/** A second address that can get the money out if the first key is lost. */
export function Backup({ igloo }: { igloo: IglooState }) {
  const now = useNow(), change = useSend(), wallet = useCurrentWallet(), target = { igloo: igloo.id, quoteType };
  const [text, setText] = useState(""), to = address(text), { backup, pendingBackup: pending } = igloo, delay = igloo.rules.exitDelayMs;
  const alone = wallet?.name === passkeys.name && passkeys.synced === false;
  const ready = pending && now !== null && now >= pending.readyAt, lapsed = pending && now !== null && now >= pending.readyAt + APPLY_WINDOW_MS;
  return (
    <section className={`card backup ${alone && !backup ? "hot" : ""}`} aria-label="Backup address">
      <h2>If you lose your key</h2>
      <p>{alone && !backup
        ? "Your passkey lives on this device only. If the device is gone, so is the key. Name a second Sui address you control."
        : "A backup address can start an exit and collect it after the wait. It can't trade or change your rules, and you can call its exits off."}</p>
      {backup && <p>Backup: <a href={explorer("account", backup)} target="_blank" rel="noreferrer">{short(backup)}</a></p>}
      {pending && now !== null && (
        <div className="note">
          <p>{lapsed ? `Your request for ${short(pending.address)} has lapsed.` : ready ? `${short(pending.address)} is ready to become your backup.` : <>{short(pending.address)} in <time>{countdown(pending.readyAt - now)}</time>.</>}</p>
          {ready && !lapsed && <Button primary busy={change.isPending} onClick={() => change.mutate({ build: (tx) => act.applyBackup(tx, target) })}>Use it</Button>}
        </div>
      )}
      <form className="inline" onSubmit={(e) => { e.preventDefault(); if (to) change.mutate({ build: (tx) => act.setBackup(tx, { ...target, backup: to }) }, { onSuccess: () => setText("") }); }}>
        <input value={text} spellCheck={false} autoComplete="off" aria-label="Backup address" placeholder="0x…" aria-invalid={!!text && !to} onChange={(e) => { setText(e.target.value); change.reset(); }} />
        <Button type="submit" busy={change.isPending} disabled={!to || to === igloo.owner}>{backup ? "Change it" : "Set it"}</Button>
        {(backup || pending) && <Button className="quiet" busy={change.isPending} onClick={() => change.mutate({ build: (tx) => act.removeBackup(tx, target) })}>Remove</Button>}
      </form>
      {delay > 0 && <p className="fine">A new backup address starts to work after {duration(delay)}, in case someone else got hold of your key.</p>}
      <Problem error={change.error} />
    </section>
  );
}

/** Trading permissions for programs. They follow the same rules and can't take money out. */
export function Bots({ igloo, markets }: { igloo: IglooState; markets: Market[] }) {
  const hire = useSend(), fire = useSend(), quote = markets[0]!.quote;
  const [text, setText] = useState(""), [budget, setBudget] = useState("100"), to = address(text);
  let size = 0n;
  try { size = parseAmount(budget, quote.decimals); } catch { /* the button stays off */ }
  const target = { igloo: igloo.id, quoteType };
  return (
    <section className="card bots" aria-label="Bots">
      <h2>Let a bot trade</h2>
      <p>Give an AI agent a budget. It buys under your rules and sells only what it bought. It can&apos;t withdraw, thaw a frozen buy or change a rule.</p>
      {igloo.agents.map((a) => (
        <div key={a.cap} className="bot">
          <p>
            <a href={explorer("object", a.cap)} target="_blank" rel="noreferrer">{short(a.cap)}</a> may still spend <b>{amount(a.budgetLeft, quote.decimals)} {quote.symbol}</b>
            {markets.filter((m) => a.coins[act.typeOf(m.base)]).map((m) => `, holds ${amount(a.coins[act.typeOf(m.base)]!, m.base.decimals)} ${m.base.symbol}`)}
          </p>
          <Button busy={fire.isPending} onClick={() => fire.mutate({ build: (tx) => act.revokeCap(tx, { ...target, cap: a.cap }) })}>Take it back</Button>
        </div>
      ))}
      <form className="inline" onSubmit={(e) => { e.preventDefault(); if (to && size) hire.mutate({ build: (tx) => act.issueCap(tx, { ...target, budget: size, to }) }, { onSuccess: () => setText("") }); }}>
        <input value={text} spellCheck={false} autoComplete="off" aria-label="The bot's address" placeholder="The bot's own address, 0x…" aria-invalid={!!text && !to} onChange={(e) => { setText(e.target.value); hire.reset(); }} />
        <label className="budget"><input value={budget} inputMode="decimal" aria-label="Budget" onChange={(e) => setBudget(e.target.value.replace(",", "."))} />{quote.symbol}</label>
        <Button type="submit" busy={hire.isPending} disabled={!to || !size}>Let it in</Button>
      </form>
      <Problem error={hire.error ?? fire.error} />
      <details>
        <summary>Connect it over MCP</summary>
        <pre><code>{JSON.stringify({ mcpServers: { "not-yeti": {
          command: "node", args: ["mcp/src/main.ts"],
          env: { NOTYETI_KEY: "suiprivkey… (the bot's own key)", NOTYETI_OWNER: igloo.owner, NOTYETI_SITE: location.origin },
        } } }, null, 2)}</code></pre>
      </details>
    </section>
  );
}
