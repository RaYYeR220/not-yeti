# What we claim, and how to check it

**On Sui**: anyone can look it up. **Repeatable**: a script in this repo gives the same answer. **Our own test**: we made the test, so read it with that in mind.

| Claim | Kind | Check |
|---|---|---|
| A buy that breaks your rules can't go through, whichever app sends it | On Sui | `npm run verify`; `begin_buy` in [`igloo.move`](move/notyeti/sources/igloo.move) |
| None of our keys can move your coins | On Sui | The core can't be upgraded: `npm run verify` shows the transaction that destroyed the permission. No function in it lets an admin reach an igloo. The admin can allow another exchange adapter or pool, but every trade still needs its owner or their bot, and the core checks that the lowest price they signed was met |
| You can't freeze buys in advance and use them right after a loss | On Sui | "jump back in with the second frozen buy" in [PROOF.md](PROOF.md) |
| Lofi can add minutes, up to your limit, and nothing else | On Sui | "Lofi asks for more than the owner allowed" in [PROOF.md](PROOF.md) |
| A bot stays in its budget, sells only what it bought and can't withdraw. When you sell its coins, its right to sell goes with them | On Sui | The bot's refusals in [PROOF.md](PROOF.md) |
| Traders need no SUI for gas | On Sui | Open any transaction in [PROOF.md](PROOF.md): the sponsor paid the gas |
| Only you can read your diary | On Sui, our own test | `scripts/diary-check.ts` lets a stranger ask the real key servers for your key |
| 39 of 800 wallets ran hot and put in 30% of the money | Repeatable | `scripts/trades.ts`, then `scripts/replay.ts` |
| An hour's wait would have cost buyers 2% on 7–8 December 2024 | Repeatable | `scripts/wait-cost.ts` |
| Lofi made the right call on 40 of 40 messages, a keyword list on 20 | Our own test | [`results/lofi-eval-blind.json`](results/lofi-eval-blind.json): every message and reply |

## What we don't claim

- **That Lofi saves you money.** In the trades we looked at, hot buys did no worse than calm ones, and waiting can cost you.
- **That the 39 wallets were wrong, or that Not Yeti stopped them.** It didn't exist yet. Our usual rules would have frozen those buys.
- **That puzzles calm people down.** The game costs a minute of attention. That's all it proves.
- **That it stops a thief.** Somebody with your key trades as you.
- **That Seal's key servers can't cheat.** Two of the three together could open a diary page.
- **That it's audited.** It isn't, so on mainnet an igloo takes no more deposits once it holds 100 SUI.
- **That you can't get around it.** You can trade from another wallet, or add a pool you control.
- **That it has users.** The traders in [PROOF.md](PROOF.md) are ours, on both networks.

## What isn't real

- **PLAY and SNOW** are practice coins we made for testnet. Cetus is real, and so is the pool, but we filled it. On mainnet nothing is practice: real SUI, real LOFI, and a Cetus pool that isn't ours.
- **The diary** runs on testnet only.
- **The arcade on the website** runs in your browser. In the app the chain deals the boards and checks the moves.
