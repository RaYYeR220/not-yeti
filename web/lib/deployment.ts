import type { Deployment } from "notyeti";
import testnet from "../../deployments/testnet.json" with { type: "json" };

export const deployment = testnet as Deployment;
