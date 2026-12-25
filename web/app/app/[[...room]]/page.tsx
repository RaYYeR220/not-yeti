import { notFound } from "next/navigation";
import { AppRoom } from "../../../components/AppRoom.tsx";

const rooms = ["past", "diary", "igloo"] as const;

export const generateStaticParams = () => [{ room: [] }, ...rooms.map((r) => ({ room: [r] }))];

export default async function Page({ params }: { params: Promise<{ room?: string[] }> }) {
  const [room = "", ...rest] = (await params).room ?? [];
  if (rest.length || (room && !(rooms as readonly string[]).includes(room))) notFound();
  return <AppRoom room={room as "" | (typeof rooms)[number]} />;
}
