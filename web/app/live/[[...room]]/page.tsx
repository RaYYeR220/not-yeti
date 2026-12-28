import type { Metadata } from "next";
import { roomPage, roomParams } from "../../../components/rooms.tsx";

export const metadata: Metadata = { title: "Real money · Not Yeti", description: "Trade real LOFI on Sui mainnet, under the rules you set while you were calm." };
export const generateStaticParams = roomParams;
export default roomPage("mainnet");
