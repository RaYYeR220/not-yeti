# Not Yeti

**When you buy hot, Lofi freezes the trade on-chain for ten minutes.** Wait it out, cancel for free, or win an ice puzzle and halve the wait.

![39 of these 800 ran hot](web/app/opengraph-image.png)

On 27 and 28 December 2024, 800 wallets bought LOFI on Cetus. 39 of them bought too often, too big, or straight back into a loss. Those 39 put in 30% of all the money.

Token checkers look at the coin. Not Yeti looks at the person buying it.

[Watch the demo](https://youtu.be/gP5T7uofrCI) · [Open the app](https://not-yeti.vercel.app/app) · [Trade real LOFI](https://not-yeti.vercel.app/live) · [Play a board](https://not-yeti.vercel.app/play) · [Docs](https://not-yeti.vercel.app/docs) · [Review it in five minutes](JUDGES.md) · [Proof](PROOF.md) · [Claims](CLAIMS.md)

You need a browser with a fingerprint, a face or a PIN. No wallet, no SUI, no seed phrase: you start with practice money on Sui testnet. When you're ready, the same app trades real LOFI on Sui mainnet, through the LOFI/SUI pool on Cetus.

## How it works

You keep your trading money in an *igloo*, an object on Sui that only you can trade from. It holds the rules you set for yourself:

| A buy is hot when | Usual limit | In those two days |
|---|---|---|
| you buy too often | 2 calm buys an hour | 133 buys |
| you buy a coin back after selling it at a loss | within 1 hour | 41 buys |
| you buy much bigger than you usually do | 3 times your average | 13 buys |

A hot buy can't go through. The contract aborts it, whichever app sent it. It can only be frozen, and then you have three ways out:

- **Wait.** When the ice is gone you confirm at the new price. Do nothing and nothing is bought.
- **Cancel.** Free, at any moment.
- **Play.** Proof of Chill is three sliding puzzles drawn by Sui's own randomness. The contract replays every move, and a win halves the time that's left.

While you wait you can talk to Lofi. He's an AI who works out whether you have a plan or you're chasing. If you're chasing, he adds minutes. That's all his key can do.

Selling is never frozen. Making a rule stricter works at once, making it looser takes as long as taking money out.

| | |
|---|---|
| ![A third buy within the hour, refused](docs/screens/refused.jpg) | ![An ice puzzle](docs/screens/game.jpg) |
| **Forcing it doesn't help.** The buy went to Sui and the contract refused it. | **Proof of Chill.** Three boards, and Sui checks every move. |
| ![A frozen buy with 4:05 left](docs/screens/halved.jpg) | ![Lofi answers a trader who is chasing](docs/screens/lofi.jpg) |
| **On ice.** A win halved the wait, and nothing has been bought. | **Lofi heard a chase** and added five minutes. |

```mermaid
flowchart LR
  you([You: passkey or wallet]) -->|signs an order| core
  bot([Your bot: budget, same rules]) -->|signs an order| core
  subgraph sui [Sui]
    core[notyeti<br/>igloo, rules, ice, puzzles]
    adapter[notyeti_cetus] --> cetus[(Cetus pool)]
    core -->|exact coin, pool, amount, lowest price| adapter
    adapter -->|coins, checked by the core| core
    diary[notyeti_diary]
  end
  sponsor[Gas sponsor] -.->|pays| core
  lofi[Lofi, AI] -.->|may only add time| core
  you -.->|encrypted with Seal, kept on Walrus| diary
```

## What it uses on Sui

- **Passkeys** as real accounts, so a newcomer can start with a fingerprint.
- **Sponsored gas from an address balance.** Traders need no SUI for gas. The sponsor reads each transaction before signing it.
- **Hot potatoes.** A swap is an order the adapter has to settle in the same transaction. An adapter never sees the trader's permission.
- **On-chain randomness** draws the puzzles, and Move replays the solution.
- **Derived objects** put your igloo at an address anyone can compute from yours.
- **Party objects** let Lofi answer several traders at once with a single capability.
- **Seal and Walrus** for a trading diary only you can open. On testnet only.
- **GraphQL** for your history, straight from the chain.

## What's in here

| | |
|---|---|
| [`move/notyeti`](move/notyeti) | The core: igloos, rules, ice, puzzles. Knows nothing about any DEX. |
| [`move/notyeti_cetus`](move/notyeti_cetus) | Adapter for Cetus pools. |
| [`move/notyeti_diary`](move/notyeti_diary) | Who may open a diary page. |
| [`move/playground`](move/playground) | Practice coins for testnet. |
| [`sdk`](sdk) | TypeScript: build the transactions, read the state, solve a board. |
| [`mcp`](mcp) | Lets an AI agent trade from your igloo, under your rules. |
| [`web`](web) | The app, the gas sponsor and Lofi. |
| [`scripts`](scripts) | Deploying, end-to-end checks, and the numbers on this page. |

## Run it

Needs Node 22.18 or newer.

```sh
npm install
cp web/.env.example web/.env.local   # add your keys
npm run dev -w web
```

The front page, the arcade and the docs work without any keys. Trading needs a sponsor, talking to Lofi needs a [Venice](https://venice.ai) key.

If you put it online, limit how often one visitor can ask your sponsor to pay. We use a firewall rule on Vercel: `POST /api/*`, 40 requests in 10 minutes per IP address. `SITE=https://… node scripts/limit-check.ts` tells you whether it works. The sponsor's balance is the most you can lose, so keep it small.

## Check it

```sh
npm run verify                             # our transactions, looked up on Sui, no keys needed
npm test                                   # SDK 39 tests, app 77
cd move/notyeti && sui move test           # core, 191 tests
cd move/notyeti_cetus && sui move test -e mock   # adapter, 7 tests
```

The numbers on this page come from the chain. This downloads the trades and counts again:

```sh
node scripts/trades.ts trades.json
node scripts/replay.ts trades.json replay.json
node scripts/trades.ts pump.json 88000000 88200000
node scripts/wait-cost.ts wait.json pump.json trades.json
npm run check:docs                         # do the texts still match results/?
```

## Does Lofi listen?

40 messages he hadn't seen before, each labelled in advance as a plan, a chase, unclear, or somebody in distress. The question is only whether he adds time to the right people.

| | Right out of 40 |
|---|---|
| Lofi | 40 |
| A list of trigger words | 20 |
| Adding time to everybody | 14 |

We wrote the messages ourselves, so read this as "he does what we meant", not as a study. The full list is in [`results/lofi-eval-blind.json`](results/lofi-eval-blind.json).

## Honest limits

- **Waiting isn't free, and we don't promise it pays.** On the pump of 7–8 December 2024 an hour's wait would have cost LOFI buyers 2% on average.
- **Hot buys didn't do worse** than calm ones in the trades we looked at. Not Yeti holds you to your own rules, it doesn't predict prices.
- **It covers the money in the igloo.** You can always trade from another wallet.
- **The exit delay is for you, not for a thief.** Somebody with your key could trade the money away.
- **A script can solve the puzzle.** It proves a minute spent and a solved board, not a mood.
- **If Cetus stops, sells stop.** That includes the hours after a Cetus upgrade, until we point our adapter at the new version. Coins can still leave the igloo.
- **Your own pool is a side door.** You can add any pool after the exit delay, and somebody who controls a pool controls its price. That can hide a loss from the rules, or move money out faster next time.
- **A bot shares your igloo.** Its buys count towards your limit per hour and your usual size, its losses are your losses, and its frozen buys take up room. If it gets in your way, take its permission back.
- **Send coins, not collectibles.** An NFT sent to an igloo's address stays there.
- **No audit.** The contracts are tested, also against deliberately broken copies of themselves. On mainnet an igloo takes no more deposits once it holds 100 SUI.
- **Our gas purse is small.** When it's empty you pay for your own transactions. The app keeps 0.1 SUI outside the igloo for that.
- **Lofi's words go to an AI provider.** Don't tell him anything private.

## License

MIT. Lofi the Yeti belongs to the [Lofi](https://lofitheyeti.com) team. The drawings here are our own.
