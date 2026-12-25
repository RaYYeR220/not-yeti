import { isValidPersonalMessageSignature } from "@mysten/sui/verify";
import { isValidSuiAddress, normalizeSuiAddress } from "@mysten/sui/utils";
import { Actions, Reads } from "notyeti";
import { z } from "zod";
import { deployment } from "@/lib/deployment";
import { TALK_MS, talkMessage } from "@/lib/talk";
import { client, key } from "@/server/env";
import { addMinutes, factsFrom } from "@/server/frozen";
import { ipKey, within } from "@/server/limit";
import { askLofi, type LofiSays } from "@/server/lofi";

const Address = z.string().refine(isValidSuiAddress);
const Body = z.object({
  owner: Address, block: Address,
  until: z.number(), signature: z.base64().max(4_000),
  say: z.string().trim().min(1).max(400),
  history: z.array(z.object({ who: z.enum(["trader", "lofi"]), text: z.string().max(400) })).max(8),
});

const act = new Actions(deployment);
const reads = new Reads(client, act);
const no = (error: string, status: number) => Response.json({ error }, { status });

export async function POST(request: Request) {
  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return no("Lofi didn't catch that", 400);
  const { owner, block, until, signature, say, history } = parsed.data;

  const tired = () => no("Lofi needs a nap. Try again in ten minutes", 429);
  if (!(await within(request, `talk:${ipKey(request)}`))) return tired();
  if (until < Date.now() || until > Date.now() + TALK_MS) return no("Sign in to the chat again", 401);
  const known = await isValidPersonalMessageSignature(talkMessage(block, until), signature, { client, address: owner }).catch(() => false);
  if (!known) return no("Only the trader can talk about this buy", 401);

  // Counted per trader, never per block: a stranger can sign for someone else's block.
  if (!(await within(request, `talk:${normalizeSuiAddress(owner)}`))) return tired();

  const quoteType = deployment.markets[0]!.quote.type;
  const [igloo, now] = await Promise.all([reads.igloo(owner, quoteType), reads.now()]);
  const facts = igloo && factsFrom(igloo, block, act, now);
  if (!igloo || !facts) return no("This buy isn't frozen any more", 409);

  let says: LofiSays;
  try {
    says = await askLofi({ key: process.env.VENICE_API_KEY!, facts, history, say });
  } catch (error) {
    console.error(error);
    return no("Lofi is asleep. Your rules still hold without him.", 503);
  }

  // If the chain says no, the reply still stands and nothing was added.
  let digest: string | null = null;
  if (says.addMinutes > 0) {
    digest = await addMinutes({
      client, act, lofi: key("LOFI_KEY"), sponsor: key("SPONSOR_KEY"), igloo: igloo.id, quoteType, block, minutes: says.addMinutes,
    }).catch((error) => { console.error(error); return null; });
  }
  return Response.json({ reply: says.reply, addedMinutes: digest ? says.addMinutes : 0, digest });
}
