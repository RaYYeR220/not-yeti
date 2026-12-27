/**
 * Locks a freshly published diary package for good and adds it to the deployment.
 *
 *   ADMIN_KEY=… node scripts/setup-diary.ts diary.json
 */
import { writeFileSync } from "node:fs";
import { Transaction } from "@mysten/sui/transactions";
import type { DiaryConfig } from "../sdk/src/index.ts";
import { adminKey, deploymentFile, loadDeployment, network, published, send } from "./env.ts";

if (network !== "testnet") throw new Error("These key servers and this Walrus publisher are testnet's");
const [file] = process.argv.slice(2);
if (!file) throw new Error("Usage: setup-diary.ts diary.json");
const diary = published(file);

// Whoever can upgrade the diary could let themselves read it. So nobody can.
const tx = new Transaction();
tx.moveCall({ target: "0x2::package::make_immutable", arguments: [tx.object(diary.made("::package::UpgradeCap"))] });
await send(adminKey(), tx);

const config: DiaryConfig = {
  package: diary.id,
  // Any two of the three open a page. Check that a new one lets browsers in: not all of them do.
  // The first one is itself a committee, three of five.
  servers: [
    { objectId: "0xb012378c9f3799fb5b1a7083da74a4069e3c3f1c93de0b27212a5799ce1e1e98", aggregatorUrl: "https://seal-aggregator-testnet.mystenlabs.com", weight: 1 },
    { objectId: "0x6068c0acb197dddbacd4746a9de7f025b2ed5a5b6c1b1ab44dade4426d141da2", weight: 1 }, // Ruby Nodes
    { objectId: "0x4cded1abeb52a22b6becb42a91d3686a4c901cf52eee16234214d0b5b2da4c46", weight: 1 }, // Triton One
  ],
  threshold: 2,
  publisher: "https://publisher.walrus-testnet.walrus.space",
  aggregator: "https://aggregator.walrus-testnet.walrus.space",
  epochs: 53,
};
writeFileSync(deploymentFile, JSON.stringify({ ...loadDeployment(), diary: config }, null, 2) + "\n");
console.log(`diary ${diary.id} is locked and in ${deploymentFile}`);
