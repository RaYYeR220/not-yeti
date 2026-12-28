# Review it in five minutes

No wallet, no SUI, nothing to install. You need a browser with a fingerprint, a face or a PIN. The money is practice money on Sui testnet, the contract is real.

1. Open [the app](https://not-yeti.vercel.app/app) and create a passkey. Keep the "Steady" rules and open your igloo with 1,000 PLAY.
2. Buy SNOW twice, for example 100 and 80. Both go through.
3. Enter a third buy. The app says it's your third within an hour. Press **Try to force it through**. Your buy goes to Sui anyway, and the contract aborts it. Follow the link: the explorer shows *"Not yeti: this buy breaks your own rules, freeze it first"*.
4. Press **Freeze this buy**, then **Play to halve the wait**. Push Lofi with the arrow keys, three boards in a row. Sui replays your moves, and after a minute you can halve the wait.
5. Cancel it for free, or come back when the ice is gone and decide again at the new price.
6. Open **Diary**, write why you wanted it, seal it, unlock it.

**With real money:** [not-yeti.vercel.app/live](https://not-yeti.vercel.app/live) is the same app on Sui mainnet, trading LOFI on Cetus. You can open an empty igloo there for free, or send it a little SUI. The contract is new and unaudited, so please keep it small.

**Only one minute?** [Play a board](https://not-yeti.vercel.app/play) without signing in, or look at [a buy the contract refused](https://suiscan.xyz/mainnet/tx/6qGNdrXyEDJfz3USyR1qQZXtFp8xW5iupf1N5mwWNKLz).

**Rather check the chain yourself?** After `npm install`, `npm run verify` asks public Sui nodes about 74 transactions, half of them on mainnet, and about the upgrade permissions we destroyed. It needs no keys. The list is in [PROOF.md](PROOF.md).

## The five criteria

These are the criteria the Lofi team published for CLAY.

| Criterion | What to look at |
|---|---|
| "Novel idea with the ability to scale long-term" | Token checkers rate the coin. This one watches the trader, and the rule is enforced by the contract, not by a website. The core knows no exchange: each DEX is a small adapter, and [`notyeti_cetus`](move/notyeti_cetus) is the first. |
| "Ability to onboard new users or add to Sui's TVL" | A newcomer starts with a fingerprint: no wallet, no seed phrase, no SUI for gas. Trading money stays in the owner's igloo on Sui between trades. |
| "Leverages all of Sui's resources positively" | Passkeys, sponsored gas from an address balance, hot potatoes, on-chain randomness, derived and party objects, Seal, Walrus, GraphQL. Each one does a job, listed in the [README](README.md#what-it-uses-on-sui). |
| "High integrity and passion behind the product" | Nobody can change the core any more, us included. [CLAIMS.md](CLAIMS.md) says how to check every claim, and what we don't claim. |
| "Misc. variables or X factors that make Sui better" | The front page is drawn from 5,244 real LOFI transactions. The game is a Move contract. AI agents can trade over [MCP](mcp) under the same rules as you. |
