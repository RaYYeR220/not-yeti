import { fromBase64 } from "@mysten/sui/utils";
import { z } from "zod";
import { deployment } from "@/lib/deployment";
import { client, key } from "@/server/env";
import { ipKey, within } from "@/server/limit";
import { pay } from "@/server/pay";
import { NotSponsored } from "@/server/sponsor";

const Body = z.object({ transaction: z.base64().max(24_000), signature: z.base64().max(4_000) });

export async function POST(request: Request) {
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send a transaction and a signature" }, { status: 400 });
  try {
    if (!(await within(request, `gas:${ipKey(request)}`))) return Response.json({ error: "Too many transactions. Try again in ten minutes" }, { status: 429 });
    return Response.json(await pay({
      client, deployment, sponsor: key("SPONSOR_KEY"),
      bytes: fromBase64(body.data.transaction), signature: body.data.signature,
      allows: (sender) => within(request, `gas:${sender}`),
    }));
  } catch (error) {
    if (error instanceof NotSponsored) return Response.json({ error: error.message }, { status: 403 });
    console.error(error);
    return Response.json({ error: "Couldn't send this transaction. Nothing was charged." }, { status: 502 });
  }
}

/** Who pays, so the browser can prepare the transaction. */
export function GET() {
  return Response.json({ sponsor: key("SPONSOR_KEY").toSuiAddress() });
}
