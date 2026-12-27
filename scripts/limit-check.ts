/**
 * Is a site's sponsor really behind a rate limit? Nothing in the code would
 * notice if the firewall rule went missing, so this knocks until it's stopped.
 * The requests are empty: they cost nothing, but use up your own share.
 *
 *   SITE=https://not-yeti.vercel.app node scripts/limit-check.ts
 */
const site = process.env.SITE, MOST = 60;
if (!site) throw new Error("Set SITE");

const knock = () => fetch(new URL("/api/sponsor", site), { method: "POST", body: "{}" }).then((r) => r.status);
let knocks = 0;
while (knocks < MOST && (await knock()) !== 429) knocks++;
if (knocks === MOST) throw new Error(`${MOST} requests went through and nothing stopped them. Add the firewall rule from the README`);
console.log(`stopped after ${knocks} requests`);
