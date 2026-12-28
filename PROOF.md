# Proof

Everything here happened on Sui. `npm run verify` asks public Sui nodes about every step of the two stories below. It needs no keys.

Written by `scripts/proof.ts` from the files in [`results`](results).

Each story has two traders and a bot. The sponsor paid the gas for every step. A refusal is a transaction the contract aborted, with its reason on the chain.

## Sui mainnet: real SUI, real LOFI

| | |
|---|---|
| Core `notyeti` | [`0xca646bcb37e22f3bc4a5ac6e02813c293e226f8c48a2d11a931dcd5de5b8a7dd`](https://suiscan.xyz/mainnet/object/0xca646bcb37e22f3bc4a5ac6e02813c293e226f8c48a2d11a931dcd5de5b8a7dd) |
| Adapter `notyeti_cetus` | [`0xa4de3c9ab9889e63b273e14335a003c80a69c4e8a031b2b4fc778bc45b3d5fa0`](https://suiscan.xyz/mainnet/object/0xa4de3c9ab9889e63b273e14335a003c80a69c4e8a031b2b4fc778bc45b3d5fa0) |
| Registry of igloos | [`0x85442605b1502a009d04c4217f1950775facdf52f9358d45532acb5abd2203d5`](https://suiscan.xyz/mainnet/object/0x85442605b1502a009d04c4217f1950775facdf52f9358d45532acb5abd2203d5) |
| The 60 boards | [`0x4630d69936ec19c47897e760bad3fb6b383d439c83ab882415758457858c550a`](https://suiscan.xyz/mainnet/object/0x4630d69936ec19c47897e760bad3fb6b383d439c83ab882415758457858c550a) |
| LofiCap | [`0x209c21ab9178c672de6fd2f25c9ed08cb7a3a06b083eb8d3dd6b443186e4672e`](https://suiscan.xyz/mainnet/object/0x209c21ab9178c672de6fd2f25c9ed08cb7a3a06b083eb8d3dd6b443186e4672e) |
| Cetus pool LOFI/SUI | [`0xd6918afa64d432b84b48088d165b0dda0b7459463a7d66365f7ff890cae22d2d`](https://suiscan.xyz/mainnet/object/0xd6918afa64d432b84b48088d165b0dda0b7459463a7d66365f7ff890cae22d2d) |

The whole story, 2026-12-28:

| Step | What Sui said | Transaction |
|---|---|---|
| open an igloo with 1 SUI | went through | [2NkTM3jKiu](https://suiscan.xyz/mainnet/tx/2NkTM3jKiue8ytVurtMMciyBNLk4ePEV26CWst1vGNjr) |
| open an igloo with 1 SUI | went through | [36eRqPT376](https://suiscan.xyz/mainnet/tx/36eRqPT376fh18uuXBfVnSWfmL86izoGT6GGoh4ofoiq) |
| let a bot spend up to 0.25 SUI | went through | [DezXYBVB8C](https://suiscan.xyz/mainnet/tx/DezXYBVB8CXkXk1VS82425HZte1CpD4QZAjn1HxHTew9) |
| a buy below the signed minimum | **refused:** "The price moved past your limit" | [8A6FqWio9u](https://suiscan.xyz/mainnet/tx/8A6FqWio9utmH3YeLTeYiLkaRGjhxhFyGySjrgAWNPB2) |
| the bot makes a calm buy | went through | [BBaijWUHGk](https://suiscan.xyz/mainnet/tx/BBaijWUHGkCKXyphTqDTWMKaUXCfLsR63frQCfYS7ejH) |
| a calm buy of 0.1 SUI | went through | [G711v4mMqh](https://suiscan.xyz/mainnet/tx/G711v4mMqhERaGCXd47i9tScC29kgBCBZN9aUQHG7Qxa) |
| the bot sells more than it bought | **refused:** "An agent can only sell what it bought" | [EYVK7aAo1v](https://suiscan.xyz/mainnet/tx/EYVK7aAo1vEtCVzMhJB3eLH5niN3HAp5xAiMRGQJyS4J) |
| the bot buys again right away | **refused:** "Not yeti: this buy breaks your own rules, freeze it first" | [6xtW63Ukof](https://suiscan.xyz/mainnet/tx/6xtW63UkofTaP4daFwNvtwW3TQYSRqjXeC86UboAg9r6) |
| sell everything at a small loss | went through | [92Csvoo7kD](https://suiscan.xyz/mainnet/tx/92Csvoo7kDk5fxjEh1Zy5hUAtsJN1Gwq3pHutLQHTLhE) |
| the bot goes over its budget | **refused:** "This trade is above the agent's budget" | [3GY3b2xWn1](https://suiscan.xyz/mainnet/tx/3GY3b2xWn1WJLt7oBoeDNDJ65ocMvs116Yg7VzqFsMgw) |
| buy straight back | **refused:** "Not yeti: this buy breaks your own rules, freeze it first" | [6qGNdrXyED](https://suiscan.xyz/mainnet/tx/6qGNdrXyEDJfz3USyR1qQZXtFp8xW5iupf1N5mwWNKLz) |
| the bot's hot buy is frozen | went through | [BoNAtzFgJ3](https://suiscan.xyz/mainnet/tx/BoNAtzFgJ3eJuHyykrzZnAC8fGRkJ3WNrs8VQqsWTgJ3) |
| freeze the buy and start a game | went through | [FrkEgY3NjH](https://suiscan.xyz/mainnet/tx/FrkEgY3NjHNDcFNqmBpwVLoN8Dda5so55NbR4AFnFAvW) |
| the bot tries to withdraw | **refused:** "Only the owner or the backup address can do this" | [Gb3b6hc98Q](https://suiscan.xyz/mainnet/tx/Gb3b6hc98QGMcbaiWvGQPDUrvr7mZRBcsBHL3UguQ4tC) |
| freeze a second one, just in case | went through | [88tQknho5y](https://suiscan.xyz/mainnet/tx/88tQknho5ywEB23VRpVHytdbz9p2p2CHztTvyy4ZYNJ9) |
| sell what the bot bought | went through | [4EZu3k6gT5](https://suiscan.xyz/mainnet/tx/4EZu3k6gT5vQ3Xgj8KoB9Yp84BMwChSsEq1nMG6b7gfG) |
| confirm while frozen | **refused:** "Not yeti: this ice block is still frozen" | [FZDpmtq46G](https://suiscan.xyz/mainnet/tx/FZDpmtq46Gx2PVs5a3geY8BKjbS4Vjf5RFYqMbHcLW5E) |
| the bot sells coins it no longer has | **refused:** "An agent can only sell what it bought" | [3AVFVdEDSx](https://suiscan.xyz/mainnet/tx/3AVFVdEDSxwR57FZWJafDQk62mJ2raoFCYHYCEBEk2Z7) |
| rush the game | **refused:** "Slow down: a session takes at least a minute" | [CcZNgEWbPL](https://suiscan.xyz/mainnet/tx/CcZNgEWbPLYrvQhFyzemj9e7f27EdreYRSer6hR2HES7) |
| take the bot's permission back | went through | [91KwGiG1iL](https://suiscan.xyz/mainnet/tx/91KwGiG1iLpbvtCY6KEa9zjWkKGoyjQw1D9kgznW9bSi) |
| the bot tries again | **refused:** "This trading permission was revoked" | [SjLGpw35Nx](https://suiscan.xyz/mainnet/tx/SjLGpw35NxXjmRZvdpTyrtHb9ZYQAfngSox3voPZoN7) |
| cancel its frozen buy, every coin comes back | went through | [9t1BDBV61W](https://suiscan.xyz/mainnet/tx/9t1BDBV61WMr5H33C5i4JDcwoNoXUgqryx4MdYzCiAv) |
| ask for softer rules | went through | [HqmPVDBLkB](https://suiscan.xyz/mainnet/tx/HqmPVDBLkBGd8aMgyxxsbLuJ5PuM1HapgFRCdeeV6Kpt) |
| use them at once | **refused:** "Not yeti: the delay you chose isn't over" | [472B5poE16](https://suiscan.xyz/mainnet/tx/472B5poE16vonx3YgMrcEtJnGEYgSEwGwzwpVdmabrb6) |
| a stranger tries to withdraw | **refused:** "Only the owner or the backup address can do this" | [5f7FefyXvs](https://suiscan.xyz/mainnet/tx/5f7FefyXvsvLkRnEooFuyx9B2o7qXJGuDsoTiVtczaSp) |
| ask to leave with 0.5 SUI | went through | [VKBgaJewK9](https://suiscan.xyz/mainnet/tx/VKBgaJewK9RWGpxd26jkiBJKqUUTfVhG7diHBsRvV4i) |
| leave early | **refused:** "Not yeti: the delay you chose isn't over" | [93dkNMFjdF](https://suiscan.xyz/mainnet/tx/93dkNMFjdFpqHJA2NNYmwAfrGFL9Z9R7KMwHrf9Maxnn) |
| send a wrong solution | **refused:** "Lofi didn't stop on the exit" | [AQ5XwzJYTa](https://suiscan.xyz/mainnet/tx/AQ5XwzJYTaZhxogVXLgtfnQ3BYr4ajAMaxMsoANRynX9) |
| solve three boards, the ice melts faster | went through | [8mPDp4XWvm](https://suiscan.xyz/mainnet/tx/8mPDp4XWvm27837MckptYPxuqNKTQYtruXRy1ssJ1wiW) |
| Lofi adds 10 seconds | went through | [7ZDZQmyBW4](https://suiscan.xyz/mainnet/tx/7ZDZQmyBW4BceGZjyenBanArAg2uKojuNs8dgGdH7cKR) |
| Lofi asks for more than the owner allowed | **refused:** "Lofi can't add that much time" | [D1bTTXxPZB](https://suiscan.xyz/mainnet/tx/D1bTTXxPZBsSuL8YZARgoZcchd3EwpjWWEuMTX324gkt) |
| leave with 0.5 SUI after the delay | went through | [EiyXbwuRjD](https://suiscan.xyz/mainnet/tx/EiyXbwuRjDtewVQvBAoxmCN3SC4gY2QM881WZLm88RX8) |
| the softer rules are ready now | went through | [13pkdQMpZo](https://suiscan.xyz/mainnet/tx/13pkdQMpZograawijyvbHAd5NZPkwFS7RTGigLfTRYoG) |
| confirm the thawed buy at a fresh price | went through | [Cw5XCyNE8u](https://suiscan.xyz/mainnet/tx/Cw5XCyNE8u1Vi49Vwt53iDJFS9JVvUvBsbh3EwAikKkt) |
| sell at a loss again | went through | [GpCWkAgeov](https://suiscan.xyz/mainnet/tx/GpCWkAgeovRDL9UTynCtvvWphqzqcuRsRDWqZR7nDrLD) |
| jump back in with the second frozen buy | **refused:** "You sold this coin at a loss since: cancel it and freeze it again" | [7NTpYi4NFC](https://suiscan.xyz/mainnet/tx/7NTpYi4NFC8ifCZW9GA1g15BLp6iKuKvLXwd8YhiBdyk) |
| cancel it, the money comes back | went through | [CCmTB6eBtp](https://suiscan.xyz/mainnet/tx/CCmTB6eBtp4G5s9LqVm1Qdc5aMx9DcZ1YvqqMDQDnX3E) |

## Sui testnet: practice money

| | |
|---|---|
| Core `notyeti` | [`0x85ab51c7637cd4a9f9a401b4031a4b06d1449457b19d4a76d2ae561cbd58e8d7`](https://suiscan.xyz/testnet/object/0x85ab51c7637cd4a9f9a401b4031a4b06d1449457b19d4a76d2ae561cbd58e8d7) |
| Adapter `notyeti_cetus` | [`0x7801826d98f32c13b85d37c592296f4da2d2b3e2051575999041c66961686c16`](https://suiscan.xyz/testnet/object/0x7801826d98f32c13b85d37c592296f4da2d2b3e2051575999041c66961686c16) |
| Diary `notyeti_diary` | [`0x795dcc3764eb48f0764eaa244bcd96a4251ebbe1738b1ebb6ee70e76e5c2a2ce`](https://suiscan.xyz/testnet/object/0x795dcc3764eb48f0764eaa244bcd96a4251ebbe1738b1ebb6ee70e76e5c2a2ce) |
| Registry of igloos | [`0x5b4dfed67631c5b24bccea7191a0b4f954ca6a86992d573cb05267151ce0b7e1`](https://suiscan.xyz/testnet/object/0x5b4dfed67631c5b24bccea7191a0b4f954ca6a86992d573cb05267151ce0b7e1) |
| The 60 boards | [`0xe53c17837d7e751a502b5f0a6335e40615cf3c4d6ef141c738ac3db200bf4fbc`](https://suiscan.xyz/testnet/object/0xe53c17837d7e751a502b5f0a6335e40615cf3c4d6ef141c738ac3db200bf4fbc) |
| LofiCap | [`0xf3682f9ff21b2af26a320e83ccc13268568a2861b519e6691252f72d2c8390ba`](https://suiscan.xyz/testnet/object/0xf3682f9ff21b2af26a320e83ccc13268568a2861b519e6691252f72d2c8390ba) |
| Cetus pool SNOW/PLAY | [`0xbaf792348cbd3e27a42c8195c0810b879c0f47221c2ed87275337564195c977b`](https://suiscan.xyz/testnet/object/0xbaf792348cbd3e27a42c8195c0810b879c0f47221c2ed87275337564195c977b) |

The whole story, 2026-12-27:

| Step | What Sui said | Transaction |
|---|---|---|
| open an igloo with 1,000 PLAY | went through | [8UDDbkYMFa](https://suiscan.xyz/testnet/tx/8UDDbkYMFaJcr74yyB7Fq65MR7Fn5i9uCJTQ32iVff1k) |
| open an igloo with 1,000 PLAY | went through | [CyefVdLBA7](https://suiscan.xyz/testnet/tx/CyefVdLBA7uf6KYQUZWnFnMUjQfBP6o13N52vVADBr6m) |
| let a bot spend up to 250 PLAY | went through | [qZgi3bTXEB](https://suiscan.xyz/testnet/tx/qZgi3bTXEBFZeeipwmPXkRTt2HR6tFDcAoQMaW6otBM) |
| a buy below the signed minimum | **refused:** "The price moved past your limit" | [8LYdJdWzER](https://suiscan.xyz/testnet/tx/8LYdJdWzERSFLnzGUQehUH3stLPpc7PBxbwdD4yAzLQq) |
| the bot makes a calm buy | went through | [BS2CH5QgaX](https://suiscan.xyz/testnet/tx/BS2CH5QgaXaRvYdpUUH2zHhcopv4ij5DzbtuuLC4Pwmv) |
| a calm buy of 100 PLAY | went through | [3Z4TDJpLx1](https://suiscan.xyz/testnet/tx/3Z4TDJpLx1X7RkEaidCFYy8qyhRbnvx5B88U4xaPLR6A) |
| the bot sells more than it bought | **refused:** "An agent can only sell what it bought" | [7VD3iA71ER](https://suiscan.xyz/testnet/tx/7VD3iA71ER5kcVhLxXwgtNLfiViymT9r8vB3f1JZGBAk) |
| sell everything at a small loss | went through | [6QNr1hzfHy](https://suiscan.xyz/testnet/tx/6QNr1hzfHywBqAsjHrJoJc43ohdejjGBWvHeLxERkH8z) |
| the bot buys again right away | **refused:** "Not yeti: this buy breaks your own rules, freeze it first" | [5L8qrii3BZ](https://suiscan.xyz/testnet/tx/5L8qrii3BZu3FFQd2WHNkbLt7hs1ZWoyErAuEZ7evgUa) |
| buy straight back | **refused:** "Not yeti: this buy breaks your own rules, freeze it first" | [5ezmqHquDc](https://suiscan.xyz/testnet/tx/5ezmqHquDcnJsAsbPv3UfkkVPJ3rf9DCbMRYgGCiK85b) |
| the bot goes over its budget | **refused:** "This trade is above the agent's budget" | [BAaNyFWKvk](https://suiscan.xyz/testnet/tx/BAaNyFWKvkN9nd4nQdajxpZ5eLFv2iax6hSH63JNfxjA) |
| freeze the buy and start a game | went through | [5qRowGXFYw](https://suiscan.xyz/testnet/tx/5qRowGXFYwAStnDVGQSooGG22iAxkRDHBhVrdjfaem26) |
| the bot's hot buy is frozen | went through | [EmV7KoLfYh](https://suiscan.xyz/testnet/tx/EmV7KoLfYhYLTzN9rxHoJjQvNHVXpWzUV8a7ostigoQw) |
| the bot tries to withdraw | **refused:** "Only the owner or the backup address can do this" | [95Gb2KH54D](https://suiscan.xyz/testnet/tx/95Gb2KH54DLUqw2pax66Pm3kSzhyPH6YBNv9mWRTusoT) |
| freeze a second one, just in case | went through | [EcCej2zvps](https://suiscan.xyz/testnet/tx/EcCej2zvpsoaFWHup3C4pohRgJzYbxtBqceJvSuZfxjp) |
| sell what the bot bought | went through | [EgDthmtWxK](https://suiscan.xyz/testnet/tx/EgDthmtWxKDjLCFG6Vdi7RQEQKSGhwzh5sS591fjcgLp) |
| confirm while frozen | **refused:** "Not yeti: this ice block is still frozen" | [BNpxBthjAx](https://suiscan.xyz/testnet/tx/BNpxBthjAxRgVmjZHQTunKM3K4AqApmECzWfLyhjSnzd) |
| the bot sells coins it no longer has | **refused:** "An agent can only sell what it bought" | [AKuxmRrMuM](https://suiscan.xyz/testnet/tx/AKuxmRrMuMaiZKL1ciA88qzzRyxHvSJHHdkXQEKpNGSa) |
| rush the game | **refused:** "Slow down: a session takes at least a minute" | [J4SziE5ARd](https://suiscan.xyz/testnet/tx/J4SziE5ARdxVKwTYovevKyq8ajb4qxuoWAuEJjRGTBCr) |
| take the bot's permission back | went through | [F5Kzm1k7Fc](https://suiscan.xyz/testnet/tx/F5Kzm1k7FcXziw8sx2aQkWtg6ycdtqrQn5evNmp5XG3W) |
| the bot tries again | **refused:** "This trading permission was revoked" | [5Q48S9vcGn](https://suiscan.xyz/testnet/tx/5Q48S9vcGnzwi3TZRFQR9jNcEQysv2f1ifYCSQxBfA3r) |
| cancel its frozen buy, every coin comes back | went through | [Huy2DUmQ2Q](https://suiscan.xyz/testnet/tx/Huy2DUmQ2QwXD8odcAbttz5C52xaMjsFSHpiUK8tAwtd) |
| ask for softer rules | went through | [HPvffNwHrk](https://suiscan.xyz/testnet/tx/HPvffNwHrkfhjDpbd3yFf6YL4xSr6VZFiFrRV39fCV99) |
| use them at once | **refused:** "Not yeti: the delay you chose isn't over" | [EH14SD8v9c](https://suiscan.xyz/testnet/tx/EH14SD8v9cVVh5zShYqnR4vNzqSC9oAsF7rMYDNkhdHx) |
| a stranger tries to withdraw | **refused:** "Only the owner or the backup address can do this" | [3vnMfNZ8D7](https://suiscan.xyz/testnet/tx/3vnMfNZ8D7xdZwyQzMTCyPgc8y42bi83RV4YiUfEgtBa) |
| ask to leave with 500 PLAY | went through | [CFmzmdBisU](https://suiscan.xyz/testnet/tx/CFmzmdBisUPzFwQDustRQTmxgGuVWAsonNHrVandFbsQ) |
| leave early | **refused:** "Not yeti: the delay you chose isn't over" | [DDwesB3Mw3](https://suiscan.xyz/testnet/tx/DDwesB3Mw37dM3YeQnUUFgP7SNjoYkhvogeptnanWpNJ) |
| send a wrong solution | **refused:** "Lofi didn't stop on the exit" | [GqvYnJSngM](https://suiscan.xyz/testnet/tx/GqvYnJSngMUbAKtkR6Me1C36jRZhLxLDp51oqW3pAgZF) |
| solve three boards, the ice melts faster | went through | [wgze23Qkbi](https://suiscan.xyz/testnet/tx/wgze23Qkbif3K73MR1gCWxDiohLhtV6Tu9DNtkEzW4d) |
| Lofi adds 10 seconds | went through | [3M6ErQ3wdn](https://suiscan.xyz/testnet/tx/3M6ErQ3wdnPg9c9vdai9sdp5EGZRvCux8gP4JZdquSQe) |
| Lofi asks for more than the owner allowed | **refused:** "Lofi can't add that much time" | [wiBw31Uqtr](https://suiscan.xyz/testnet/tx/wiBw31Uqtrt5MqdSmUDm78dpJjiLi9fmwSTv28yFwkR) |
| leave with 500 PLAY after the delay | went through | [9agNhVg1GT](https://suiscan.xyz/testnet/tx/9agNhVg1GTLeASX9ULzFWa3PSYRPnoLQWmB5NFTCDELU) |
| the softer rules are ready now | went through | [EYvSXHJjUi](https://suiscan.xyz/testnet/tx/EYvSXHJjUiminHY5y5JBJYXrN8EXUTW1UbfqKg1qe82K) |
| confirm the thawed buy at a fresh price | went through | [AyN5NpvTQD](https://suiscan.xyz/testnet/tx/AyN5NpvTQDmGWMqsdgAvzmeiongPtdkCuRDiwUprLbWN) |
| sell at a loss again | went through | [bjqbQrGMjm](https://suiscan.xyz/testnet/tx/bjqbQrGMjm7ekdvFBw9tLnwihF5nHWSViotPww6zvZf) |
| jump back in with the second frozen buy | **refused:** "You sold this coin at a loss since: cancel it and freeze it again" | [96g78gYJ16](https://suiscan.xyz/testnet/tx/96g78gYJ16nr2XBXwRPwDmd1RGnvvtxU2zUdgSpkncrY) |
| cancel it, the money comes back | went through | [AbF3KS2497](https://suiscan.xyz/testnet/tx/AbF3KS2497pSKKNMNjmTfgkMR4MRND6VRG7Y9CrnDkym) |

## An AI agent over MCP, on testnet, 2026-12-27

| Call | Answer | Transaction |
|---|---|---|
| look  | Balances: 1000 PLAY, 0 SNOW |  |
| trade buy SNOW 100 | Done: 100 PLAY for about 87621.724518 SNOW. | [9Y7noQGXBb](https://suiscan.xyz/testnet/tx/9Y7noQGXBb61VgH9W27339G3Yh4Qtiq5TuoGcstXjXd2) |
| quote buy SNOW 50 | 50 PLAY gives about 43506.24982 SNOW. The rules would stop this buy: there were already too many buys in the last hour. It can only be frozen. |  |
| trade buy SNOW 50 | **refused:** Not yeti: there were already too many buys in the last hour. Use "freeze" to put this buy on ice; only the owner can confirm it later. |  |
| freeze SNOW 50 | Frozen for 10 min. The owner decides after that. | [2S1fAMKELC](https://suiscan.xyz/testnet/tx/2S1fAMKELCvRxZ4aoY8eYQnT4DdJk6uB9yCSw5gVTf9A) |
| freeze SNOW 101 | **refused:** This trade is above the agent's budget |  |
| trade sell SNOW 1000 | Done: 1000 SNOW for about 1.12372 PLAY. | [H6vDPkUwCz](https://suiscan.xyz/testnet/tx/H6vDPkUwCzpWsBUwpUWPjoZksxptsNQq4cJZ62mDkwLX) |
| trade sell SNOW 150000 | **refused:** An agent can only sell what it bought |  |
| look  | Balances: 851.12372 PLAY, 86621.724518 SNOW |  |
| trade buy SNOW 1 | **refused:** The owner hasn't given this agent a trading permission, or took it back |  |

## The diary, on testnet, 2026-12-27

- Encrypted with Seal, stored on Walrus as `7YZF23_aB-UAhyZjn7C-1BtJyefrj8RZPg-kZ3SZHJE`, noted on Sui in [AH2hsHn5Jc](https://suiscan.xyz/testnet/tx/AH2hsHn5Jcphgw8Ra3ahhd5urNyHsfcExyqK3AUfsy4r).
- The writer read it back.
- A stranger asked the key servers for the writer's key and got: `NoAccessError: User does not have access to one or more of the requested keys`
