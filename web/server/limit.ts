import { checkRateLimit } from "@vercel/firewall";

/** Id of the rate limit rule in the project's firewall settings. Every key gets its own bucket. */
const RULE = "not-yeti";

type Check = (rule: string, o: { request: Request; rateLimitKey: string; timeout: number }) => Promise<{ rateLimited: boolean; error?: string }>;

/**
 * True if none of these keys has used up its share. Money and paid AI calls
 * hang on this, so when the counter can't be asked the answer is no.
 */
export async function within(request: Request, ...keys: string[]): Promise<boolean> {
  return process.env.VERCEL ? ask(checkRateLimit, request, keys) : true;
}

export async function ask(check: Check, request: Request, keys: string[]): Promise<boolean> {
  try {
    const answers = await Promise.all(keys.map((rateLimitKey) => check(RULE, { request, rateLimitKey, timeout: 2_000 })));
    return answers.every((a) => !a.rateLimited && !a.error);
  } catch (error) {
    console.error("Rate limit check failed", error);
    return false;
  }
}

/** One home counts once: IPv6 hands every home a whole /64, so only that part is used. */
export function ipKey(request: Request): string {
  const ip = request.headers.get("x-real-ip") ?? "unknown";
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [head = "", tail = ""] = ip.split("::");
  const left = head ? head.split(":") : [], right = tail ? tail.split(":") : [];
  const all = ip.includes("::") ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return all.slice(0, 4).map((part) => parseInt(part, 16).toString(16)).join(":");
}
