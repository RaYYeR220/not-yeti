import Link from "next/link";

export default function Home() {
  return (
    <main>
      <h1>Not Yeti</h1>
      <Link href="/app">Open the app</Link> <Link href="/play">Play a board</Link>
    </main>
  );
}
