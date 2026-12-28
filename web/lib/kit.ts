"use client";
import { createDAppKit } from "@mysten/dapp-kit-react";
import { SuiGraphQLClient } from "@mysten/sui/graphql";
import { SuiGrpcClient } from "@mysten/sui/grpc";
import { getWallets } from "@mysten/wallet-standard";
import { QueryClient } from "@tanstack/react-query";
import { Actions, Reads } from "notyeti";
import { History } from "notyeti/history";
import { deployment, network } from "./here.ts";
import { browserPasskeys } from "./passkey.ts";
import { PasskeyWallet } from "./passkey-wallet.ts";

const node = { testnet: process.env.NEXT_PUBLIC_SUI_RPC_TESTNET, mainnet: process.env.NEXT_PUBLIC_SUI_RPC_MAINNET }[network];
export const client = new SuiGrpcClient({
  network, baseUrl: node ?? `https://fullnode.${network}.sui.io:443`,
});
export const act = new Actions(deployment);
export const reads = new Reads(client, act);
export const history = new History(new SuiGraphQLClient({ network, url: `https://graphql.${network}.sui.io/graphql` }), deployment);
export const quoteType = deployment.markets[0]!.quote.type;

/** One cache for all rooms of the app. */
export const queries = new QueryClient();

export const passkeys = new PasskeyWallet({
  clients: [client], provider: browserPasskeys(), store: localStorage,
  hasIgloo: async (address) => (await reads.igloo(address, quoteType)) !== null,
});

export const kit = createDAppKit({
  networks: [network],
  createClient: () => client,
  slushWalletConfig: { appName: "Not Yeti" },
  walletInitializers: [{ id: "passkey", initialize: () => ({ unregister: getWallets().register(passkeys) }) }],
});

declare module "@mysten/dapp-kit-react" {
  interface Register { dAppKit: typeof kit }
}
