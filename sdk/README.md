# notyeti

Build [Not Yeti](../README.md) transactions from TypeScript, and read what's on-chain. Works in a browser, on a server or in a bot.

```ts
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { Transaction } from "@mysten/sui/transactions";
import { Actions, Reads, parseAmount } from "notyeti";
import deployment from "../deployments/testnet.json" with { type: "json" };

const client = new SuiGrpcClient({ network: "testnet", baseUrl: "https://fullnode.testnet.sui.io:443" });
const act = new Actions(deployment), reads = new Reads(client, act);

const market = deployment.markets[0];
const igloo = act.iglooId(me, market.quote.type);
const amount = parseAmount("150", market.quote.decimals);

// The price, and the rules this buy would break.
const quote = await reads.quote({ market, side: "buy", amount, igloo });

const tx = new Transaction();
if (quote.reasons.length) act.freeze(tx, { igloo, market, amount });
else act.buy(tx, { igloo, market, amount, minOut: (quote.amountOut * 99n) / 100n });
```

`quote.reasons` comes from the contract itself, by simulating the buy, so it can't drift away from what the contract will do.

| | |
|---|---|
| `Actions` | Adds calls to a transaction: `open`, `deposit`, `buy`, `sell`, `freeze`, `cancel`, `thaw`, `startGame`, `finishGame`, `requestExit`, `claimExit`, `setRules`, `issueCap` and the rest. |
| `Reads` | `igloo` for the whole state, `quote`, `boards`, `sessions`, and `now` for the chain's clock. |
| `solve`, `slide` | The puzzle, move for move as the contract plays it. |
| `flagsFor`, `reasons` | The three rules as plain functions. |
| `prepare` | Builds a transaction that somebody else pays for. |
| `refusal` | Turns an abort into its name and a sentence for people. |
| `notyeti/history` | A trader's past from Sui's GraphQL. |
| `notyeti/diary` | Encrypted diary pages: Seal and Walrus. |

It isn't on npm yet. Use it from this repository.
