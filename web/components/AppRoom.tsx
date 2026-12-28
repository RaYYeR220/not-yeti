"use client";
import dynamic from "next/dynamic";
import type { Network } from "../lib/deployment.ts";
import type { Room } from "./App.tsx";

/** Wallets and passkeys only exist in a browser, so the server doesn't try. */
const App = dynamic(() => import("./App.tsx"), { ssr: false });
export const AppRoom = (where: { network: Network; room: Room }) => <App {...where} />;
