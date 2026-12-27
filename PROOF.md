# Proof

Everything here happened on Sui testnet. `npm run verify` asks a public Sui node about every transaction in the first table. It needs no keys.

Written by `scripts/proof.ts` from the files in [`results`](results).

## On Sui

| | |
|---|---|
| Core `notyeti` | [`0x0099f807b3de2c15e4e35f482b6b6b8782f50011cc381fdc149039776abe94b1`](https://suiscan.xyz/testnet/object/0x0099f807b3de2c15e4e35f482b6b6b8782f50011cc381fdc149039776abe94b1) |
| Adapter `notyeti_cetus` | [`0x92daed24980e3dfeec144f28c0b48c81619c5a71e20eadcf7b5481737b08da25`](https://suiscan.xyz/testnet/object/0x92daed24980e3dfeec144f28c0b48c81619c5a71e20eadcf7b5481737b08da25) |
| Diary `notyeti_diary` | [`0xc276a8b4be6975b1c6919110a9698b8c757dca23f39fe10f81ced4820329a6d8`](https://suiscan.xyz/testnet/object/0xc276a8b4be6975b1c6919110a9698b8c757dca23f39fe10f81ced4820329a6d8) |
| Registry of igloos | [`0xd0d721d6ebee3e3e44117bc25d1cd1a45c5945b564451d56214f8490f9e7787b`](https://suiscan.xyz/testnet/object/0xd0d721d6ebee3e3e44117bc25d1cd1a45c5945b564451d56214f8490f9e7787b) |
| The 60 boards | [`0xbcec0e3a50db9155549fc14d079368d5efa99a39da253e09d0f4738b9390e3ca`](https://suiscan.xyz/testnet/object/0xbcec0e3a50db9155549fc14d079368d5efa99a39da253e09d0f4738b9390e3ca) |
| LofiCap | [`0x30872a0621d93398186dda9f9cdbec06edae4e3b7e5c8163f3ed362f19944ab3`](https://suiscan.xyz/testnet/object/0x30872a0621d93398186dda9f9cdbec06edae4e3b7e5c8163f3ed362f19944ab3) |
| Cetus pool SNOW/PLAY | [`0xbaf792348cbd3e27a42c8195c0810b879c0f47221c2ed87275337564195c977b`](https://suiscan.xyz/testnet/object/0xbaf792348cbd3e27a42c8195c0810b879c0f47221c2ed87275337564195c977b) |

## The whole story, 2026-12-27

Two traders and a bot, none of them holding any SUI. A refusal is a transaction the contract aborted, with its reason on the chain.

| Step | What Sui said | Transaction |
|---|---|---|
| open an igloo with 1,000 PLAY | went through | [E1p3RyPq1z](https://suiscan.xyz/testnet/tx/E1p3RyPq1zVDr33MDcChUpVT8m75jk6R2r2eJPSh1RKt) |
| open an igloo with 1,000 PLAY | went through | [DZAraDQbzm](https://suiscan.xyz/testnet/tx/DZAraDQbzmaRRB7UdFnz674upBQVkW62NqPPTByNbV8P) |
| let a bot spend up to 250 PLAY | went through | [6x54WkR8rj](https://suiscan.xyz/testnet/tx/6x54WkR8rjpzAsMdsEuEnNC7RrbYdG4U87kzyuYnivSG) |
| a buy below the signed minimum | **refused:** "The price moved past your limit" | [4NTAFxN4b1](https://suiscan.xyz/testnet/tx/4NTAFxN4b1QWckwATpF2ueCWawgTfJkqWbRuUAHz8diE) |
| the bot makes a calm buy | went through | [6T2J197pkp](https://suiscan.xyz/testnet/tx/6T2J197pkpRcKU4Hn5gsLkxNgijMWdQZNumg1qKE2rgq) |
| a calm buy of 100 PLAY | went through | [4iZSjusycX](https://suiscan.xyz/testnet/tx/4iZSjusycXBiTKhKVnu76HUZibJ8TDkw7vMWZ22SZAgk) |
| sell everything at a small loss | went through | [AbAnZYe1qZ](https://suiscan.xyz/testnet/tx/AbAnZYe1qZwzssiZzVAjWScyAAjmiuGFwU5K1Td1NFVA) |
| the bot sells more than it bought | **refused:** "An agent can only sell what it bought" | [E9YygEhyH1](https://suiscan.xyz/testnet/tx/E9YygEhyH1Jec63xgkHkd2k8Ym1ALG4gGM8msBgiu8S2) |
| buy straight back | **refused:** "Not yeti: this buy breaks your own rules, freeze it first" | [H6Wn1ChZ15](https://suiscan.xyz/testnet/tx/H6Wn1ChZ15UHiKdneHaRoMQr22PvWLhEX4naHYhdzLpH) |
| the bot buys again right away | **refused:** "Not yeti: this buy breaks your own rules, freeze it first" | [7QZS7Pxu25](https://suiscan.xyz/testnet/tx/7QZS7Pxu25JMeDL3e3PG9XmiAJxo4kiz2nVq96SM7RSN) |
| the bot goes over its budget | **refused:** "This trade is above the agent's budget" | [5d5Q9n7FPQ](https://suiscan.xyz/testnet/tx/5d5Q9n7FPQC8QYJaKfvPnGKsKbFKgpQaHSXw7e42yFez) |
| freeze the buy and start a game | went through | [CReSteJ2NB](https://suiscan.xyz/testnet/tx/CReSteJ2NBsGwScTXWQ4S1aHMfGPeGVz3Kmk3HnGT6HD) |
| the bot's hot buy is frozen | went through | [7Djxb6CR6u](https://suiscan.xyz/testnet/tx/7Djxb6CR6uoVuucYKvwZokVXUrVXEp7AaSsQ2WV7ron9) |
| confirm while frozen | **refused:** "Not yeti: this ice block is still frozen" | [DUoY3P2LQH](https://suiscan.xyz/testnet/tx/DUoY3P2LQHafj6qmdrtvfATuxYWt2yeEL7Azty27YdEw) |
| rush the game | **refused:** "Slow down: a session takes at least a minute" | [JAfGbAqT42](https://suiscan.xyz/testnet/tx/JAfGbAqT429rCbXsVaCNWZprUqR9LA9rcPWnZYCQSi7X) |
| the bot tries to withdraw | **refused:** "Only the owner or the backup address can do this" | [HHdRdGTYrY](https://suiscan.xyz/testnet/tx/HHdRdGTYrYF8NbpT8yLmRDyaf5MtDUnSsXq1wkuku8Ji) |
| take the bot's permission back | went through | [HDYrjz45fL](https://suiscan.xyz/testnet/tx/HDYrjz45fLQfQLhRynPwo51XLzhBMeogo1BPddbTfTmg) |
| the bot tries again | **refused:** "This trading permission was revoked" | [HvEvHqQNzn](https://suiscan.xyz/testnet/tx/HvEvHqQNznbaUVQunUGfq44zMDmVUH7tHcyffjuMHUbu) |
| cancel its frozen buy, every coin comes back | went through | [9RWU3ddL6h](https://suiscan.xyz/testnet/tx/9RWU3ddL6hH96zbzXi34LKFui921gNt3EuprfsnipqYA) |
| ask for softer rules | went through | [Hkvu2Ytdar](https://suiscan.xyz/testnet/tx/Hkvu2Ytdar6abNS5iVtrmeeNrMqKE7qmdFrZbHTfwQ98) |
| use them at once | **refused:** "Not yeti: the delay you chose isn't over" | [HbicC4wyKJ](https://suiscan.xyz/testnet/tx/HbicC4wyKJuA8XSK5d3gbMaHDwZwdwyeK5aFbwvpqssf) |
| a stranger tries to withdraw | **refused:** "Only the owner or the backup address can do this" | [HYAbkV5ohh](https://suiscan.xyz/testnet/tx/HYAbkV5ohhK3pWsDG47pHZMNvieV66R7t8fx1GY9rNzS) |
| ask to leave with 500 PLAY | went through | [5rbQM5Pfj7](https://suiscan.xyz/testnet/tx/5rbQM5Pfj7NUZBNcJNn2DYs54SpWZQH6ZtunAJuDS2iS) |
| leave early | **refused:** "Not yeti: the delay you chose isn't over" | [96xAKUZmN5](https://suiscan.xyz/testnet/tx/96xAKUZmN5my7EeHEKpqxZmrqH6KmEcWpbDtGmQU4uSk) |
| send a wrong solution | **refused:** "Lofi didn't stop on the exit" | [3EU4Wv6qQS](https://suiscan.xyz/testnet/tx/3EU4Wv6qQSQQzzHYAEojR1muGtnVJxJjVd7YQkWdTNB4) |
| solve three boards, the ice melts faster | went through | [D89FipPhgW](https://suiscan.xyz/testnet/tx/D89FipPhgWqmDiqZjHPjaXG5GchiFMtBDjByb8PbYhit) |
| Lofi adds 10 seconds | went through | [AoVjCtYagz](https://suiscan.xyz/testnet/tx/AoVjCtYagzmLHyD5ZJfSPKkVdp1eH6nmxSXUJwLpGZKA) |
| Lofi asks for more than the owner allowed | **refused:** "Lofi can't add that much time" | [CmNbQz1JNL](https://suiscan.xyz/testnet/tx/CmNbQz1JNL3d1f6iJZr9YwQXeQGnCk6W4AVfDW4NRKFt) |
| leave with 500 PLAY after the delay | went through | [GKNbnQfVgz](https://suiscan.xyz/testnet/tx/GKNbnQfVgzDZ7gn9meaL54idvhNf1dyzBS1ZKdmqZAah) |
| the softer rules are ready now | went through | [Dq2gRdPsvA](https://suiscan.xyz/testnet/tx/Dq2gRdPsvAw7dmrn8hwqt4cvvNiqwzqJUD6oHJxB4GfJ) |
| confirm the thawed buy at a fresh price | went through | [5GZGuRostw](https://suiscan.xyz/testnet/tx/5GZGuRostwE6yMrhq4xzYqCtJKBj7ei1HYVuBUzig9Gg) |

## An AI agent over MCP, 2026-12-27

| Call | Answer | Transaction |
|---|---|---|
| look  | Balances: 1000 PLAY, 0 SNOW |  |
| trade buy SNOW 100 | Done: 100 PLAY for about 90128.638076 SNOW. | [64gRUKWMCU](https://suiscan.xyz/testnet/tx/64gRUKWMCUvhQ3Z4jfgAXukdreXhxhz9riH5XDMNNmCE) |
| quote buy SNOW 50 | 50 PLAY gives about 44746.561747 SNOW. The rules would stop this buy: there were already too many buys in the last hour. It can only be frozen. |  |
| trade buy SNOW 50 | **refused:** Not yeti: there were already too many buys in the last hour. Use "freeze" to put this buy on ice; only the owner can confirm it later. |  |
| freeze SNOW 50 | Frozen for 10 min. The owner decides after that. | [6FK7JyWw3E](https://suiscan.xyz/testnet/tx/6FK7JyWw3E77zruWb3Q8Rt3CoyTpd1xDQTjjSy7xsEEu) |
| freeze SNOW 101 | **refused:** This trade is above the agent's budget |  |
| trade sell SNOW 1000 | Done: 1000 SNOW for about 1.092537 PLAY. | [GAQxRGFpSn](https://suiscan.xyz/testnet/tx/GAQxRGFpSnBdDGDjaKyYSfiqwRtR2qGh9koaY2TRwsW5) |
| trade sell SNOW 150000 | **refused:** An agent can only sell what it bought |  |
| look  | Balances: 851.092537 PLAY, 89128.638076 SNOW |  |
| trade buy SNOW 1 | **refused:** The owner hasn't given this agent a trading permission, or took it back |  |

## The diary, 2026-12-27

- Encrypted with Seal, stored on Walrus as `iYHts4nLD5laNLiKTbVVrrUGvU0MC6IW4SrasIrDCBY`, noted on Sui in [BxLuJuHmip](https://suiscan.xyz/testnet/tx/BxLuJuHmipPZWpDthUBgKKDmH395Mi5EtHLn2XGKERPm).
- The writer read it back.
- A stranger asked the key servers for the writer's key and got: `NoAccessError: User does not have access to one or more of the requested keys`
