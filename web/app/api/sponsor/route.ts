import { fromBase64 } from "@mysten/sui/utils";
import { Unsure } from "notyeti";
import { z } from "zod";
import { chainOf, key } from "@/server/env";
import { canPay, pay } from "@/server/pay";
import { NotSponsored } from "@/server/sponsor";

const Body = z.object({ transaction: z.base64().max(24_000), signature: z.base64().max(4_000) });

const nowhere = () => Response.json({ error: "There is no such network" }, { status: 400 });

export async function POST(request: Request) {
  const chain = chainOf(request);
  if (!chain) return nowhere();
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Send a transaction and a signature" }, { status: 400 });
  try {
    return Response.json(await pay({
      ...chain, sponsor: key("SPONSOR_KEY"),
      bytes: fromBase64(body.data.transaction), signature: body.data.signature,
    }));
  } catch (error) {
    if (error instanceof NotSponsored) return Response.json({ error: error.message }, { status: 403 });
    console.error(error);
    if (error instanceof Unsure) return Response.json({ error: error.message, digest: error.digest }, { status: 504 });
    return Response.json({ error: "We can't pay for this right now. Nothing was sent", sent: false }, { status: 502 });
  }
}

/** Who pays, so the browser can prepare the transaction. Null when our purse is empty: then traders pay for themselves. */
export async function GET(request: Request) {
  const chain = chainOf(request);
  if (!chain) return nowhere();
  const sponsor = key("SPONSOR_KEY").toSuiAddress();
  return Response.json({ sponsor: await canPay(chain.client, sponsor) ? sponsor : null });
}
