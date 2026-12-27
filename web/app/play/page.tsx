import type { Metadata } from "next";
import Link from "next/link";
import { Arcade } from "../../components/Arcade.tsx";
import { Mark } from "../../components/Mark.tsx";

export const metadata: Metadata = { title: "Play a board · Not Yeti", description: "Slide Lofi to the exit. The game that halves the wait on a frozen trade, free to try." };

export default function Play() {
  return (
    <>
      <header className="bar"><Link href="/" className="brand"><Mark />Not Yeti</Link><Link href="/app" className="quiet">Open the app</Link></header>
      <main className="room arcade">
        <div className="arcade-text">
          <h1>Proof of Chill</h1>
          <p>Push Lofi with the arrow keys or a swipe. He slides until something stops him. Stop him on the pink square, three boards in a row.</p>
          <p className="fine">Free, no wallet. In the app the same game runs on Sui: the chain deals the boards, replays your moves and halves the wait on a frozen buy.</p>
        </div>
        <Arcade />
      </main>
    </>
  );
}
