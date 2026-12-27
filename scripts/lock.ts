/**
 * Gives up the right to change the core package, for good. Until this has run,
 * whoever holds the upgrade permission could still add a function that reaches
 * into igloos. Run it when the deployment has passed e2e.ts.
 *
 *   ADMIN_KEY=… node scripts/lock.ts core.json
 *
 * core.json is what `sui client publish --json` printed.
 */
import { Transaction } from "@mysten/sui/transactions";
import { adminKey, client, loadDeployment, published, send } from "./env.ts";

const [file] = process.argv.slice(2);
if (!file) throw new Error("Usage: lock.ts core.json");
const cap = published(file).made("::package::UpgradeCap");

const { object } = await client.getObject({ objectId: cap, include: { json: true } });
const locks = (object.json as { package: string }).package, { core } = loadDeployment();
if (locks !== core) throw new Error(`That permission belongs to ${locks}, not to the core ${core}`);

const tx = new Transaction();
tx.moveCall({ target: "0x2::package::make_immutable", arguments: [tx.object(cap)] });
const { digest } = await send(adminKey(), tx);
console.log(`locked ${core}\n${digest}`);
