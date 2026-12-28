import type { Metadata } from "next";
import { roomPage, roomParams } from "../../../components/rooms.tsx";

export const metadata: Metadata = { title: "Practice · Not Yeti" };
export const generateStaticParams = roomParams;
export default roomPage("testnet");
