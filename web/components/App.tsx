"use client";
import { DAppKitProvider, useCurrentWallet, useDAppKit, useWalletConnection } from "@mysten/dapp-kit-react";
import { QueryClientProvider } from "@tanstack/react-query";
import Link from "next/link";
import type { IglooState } from "notyeti";
import { useState } from "react";
import { explorer } from "../lib/deployment.ts";
import { act, useIgloo, useNow, useOwner } from "../lib/hooks.ts";
import { kit, passkeys, queries } from "../lib/kit.ts";
import { temper } from "../lib/temper.ts";
import { short } from "../lib/words.ts";
import { Diary } from "./Diary.tsx";
import { Ice } from "./Ice.tsx";
import { Backup, Bots } from "./Keys.tsx";
import { Lofi } from "./Lofi.tsx";
import { Mark } from "./Mark.tsx";
import { Money } from "./Money.tsx";
import { Past } from "./Past.tsx";
import { Rules } from "./Rules.tsx";
import { OpenIgloo, SignIn } from "./SignIn.tsx";
import { Status } from "./Status.tsx";
import { Swap } from "./Swap.tsx";
import { Problem } from "./ui.tsx";

export const ROOMS = { "": "Trade", past: "History", diary: "Diary", igloo: "Igloo" } as const;
export type Room = keyof typeof ROOMS;

export default function App({ room }: { room: Room }) {
  return (
    <QueryClientProvider client={queries}>
      <DAppKitProvider dAppKit={kit}><Door room={room} /></DAppKitProvider>
    </QueryClientProvider>
  );
}

function Door({ room }: { room: Room }) {
  const owner = useOwner(), { isReconnecting } = useWalletConnection();
  const { data: igloo, error } = useIgloo(owner);
  return (
    <>
      <header className="bar">
        <Link href="/" className="brand"><Mark />Not Yeti</Link>
        {igloo && (
          <nav aria-label="Rooms">
            {(Object.entries(ROOMS) as [Room, string][]).map(([key, name]) =>
              <Link key={key} href={`/app/${key}`} aria-current={room === key ? "page" : undefined}>{name}</Link>)}
          </nav>
        )}
        {owner ? <Account owner={owner} /> : <Link href="/play" className="quiet">Play a board</Link>}
      </header>
      <main className={`room ${igloo ? room || "trade" : "gate"}`}>
        {isReconnecting ? null
          : !owner ? <SignIn />
            : error && igloo === undefined ? <Problem error={error} />
              : igloo === undefined ? <p className="fine">Looking for your igloo on Sui.</p>
                : igloo === null ? <OpenIgloo />
                  : <Inside room={room} igloo={igloo} />}
      </main>
    </>
  );
}

function Inside({ room, igloo }: { room: Room; igloo: IglooState }) {
  const { markets } = act.d, wallet = useCurrentWallet(), now = useNow();
  if (room === "past") return <Past igloo={igloo} />;
  if (room === "diary") return <Diary igloo={igloo} />;
  if (room === "igloo") {
    return <><div><Money igloo={igloo} markets={markets} /><Backup igloo={igloo} /></div><div><Rules igloo={igloo} /><Bots igloo={igloo} markets={markets} /></div></>;
  }
  const alone = wallet?.name === passkeys.name && passkeys.synced === false && !igloo.backup && !igloo.pendingBackup;
  const hot = igloo.ice.length > 0 || (now !== null && temper(igloo, markets, now, act.typeOf).some((r) => r.hot));
  const stranger = igloo.exits.some((x) => x.by !== igloo.owner);
  return (
    <>
      {(alone || stranger) && (
        <p className={`notice ${stranger ? "hot" : ""}`} role="status">
          {stranger ? "Your backup address is taking money out." : "Your passkey lives on this device only."}{" "}
          <Link href="/app/igloo">{stranger ? "Check it" : "Add a backup address"}</Link>
        </p>
      )}
      <div><Swap igloo={igloo} markets={markets} /></div>
      <div><Lofi awake={hot} /><Ice igloo={igloo} /><Status igloo={igloo} markets={markets} /></div>
    </>
  );
}

function Account({ owner }: { owner: string }) {
  const dapp = useDAppKit(), [copied, setCopied] = useState(false);
  return (
    <details className="account">
      <summary>{short(owner)}</summary>
      <div>
        <button type="button" onClick={() => navigator.clipboard.writeText(owner).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1_500); })}>{copied ? "Copied" : "Copy the address"}</button>
        <a href={explorer("account", owner)} target="_blank" rel="noreferrer">See it on Sui</a>
        <button type="button" onClick={() => { queries.clear(); void dapp.disconnectWallet(); }}>Sign out</button>
      </div>
    </details>
  );
}
