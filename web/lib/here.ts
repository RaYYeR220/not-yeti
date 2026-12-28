"use client";
import { deployments, explorer as link, HOME, type Network } from "./deployment.ts";

/** Which of the two apps this page is. Fixed for as long as the page is open: see `App`. */
export const network: Network = location.pathname.startsWith(HOME.mainnet) ? "mainnet" : "testnet";
export const deployment = deployments[network]!;
export const home = HOME[network];
export const explorer = (kind: "tx" | "object" | "account", id: string) => link(network, kind, id);
