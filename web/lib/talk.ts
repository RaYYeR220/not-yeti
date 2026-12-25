/** What a trader signs once so Lofi knows who's talking. Good for one ice block, for a short while. */
export const talkMessage = (block: string, until: number) =>
  `Not Yeti: let me talk to Lofi about ice block ${block}. Valid until ${new Date(until).toISOString()}.`;

export const TALK_MS = 20 * 60_000;
