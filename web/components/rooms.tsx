import { notFound } from "next/navigation";
import { deployments, type Network } from "../lib/deployment.ts";
import type { Room } from "./App.tsx";
import { AppRoom } from "./AppRoom.tsx";

const rooms = ["past", "diary", "igloo", "backup"];

export const roomParams = () => [{ room: [] }, ...rooms.map((r) => ({ room: [r] }))];

/** /app and /live are the same rooms on two networks. */
export const roomPage = (network: Network) => async function Page({ params }: { params: Promise<{ room?: string[] }> }) {
  const [room = "", ...rest] = (await params).room ?? [];
  if (!deployments[network] || rest.length || (room && !rooms.includes(room))) notFound();
  return <AppRoom network={network} room={room as Room} />;
};
