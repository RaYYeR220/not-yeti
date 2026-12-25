import type { Deployment } from "notyeti";
import testnet from "../../deployments/testnet.json" with { type: "json" };

export const deployment = testnet as Deployment;

export const explorer = (kind: "tx" | "object" | "account", id: string) => `https://suiscan.xyz/${deployment.network}/${kind}/${id}`;
