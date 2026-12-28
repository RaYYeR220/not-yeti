import type { Deployment } from "notyeti";
import mainnet from "../../deployments/mainnet.json" with { type: "json" };
import testnet from "../../deployments/testnet.json" with { type: "json" };

export type Network = Deployment["network"];
/** `mainnet` is null until the contracts are published there. Everything about real money stays hidden until then. */
export const deployments: { testnet: Deployment; mainnet: Deployment | null } = { testnet: testnet as Deployment, mainnet: mainnet as Deployment | null };

/** The same app twice: practice money, and real money. */
export const HOME = { testnet: "/app", mainnet: "/live" } as const satisfies Record<Network, string>;

export const explorer = (network: Network, kind: "tx" | "object" | "account", id: string) => `https://suiscan.xyz/${network}/${kind}/${id}`;
