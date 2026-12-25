/** "12.5" with 9 decimals becomes 12500000000n. Refuses anything a coin can't hold. */
export function parseAmount(text: string, decimals: number): bigint {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!match) throw new Error(`"${text}" isn't an amount. Write it like 12.5`);
  const [, whole, part = ""] = match;
  if (part.length > decimals) throw new Error(`At most ${decimals} decimals`);
  const value = BigInt(whole! + part.padEnd(decimals, "0"));
  if (value === 0n) throw new Error("The amount has to be above zero");
  if (value >= 1n << 64n) throw new Error("That amount is too large");
  return value;
}

export function formatAmount(value: bigint, decimals: number, digits = 6): string {
  const text = value.toString().padStart(decimals + 1, "0");
  const part = text.slice(-decimals).slice(0, digits).replace(/0+$/, "");
  return text.slice(0, -decimals) + (part && `.${part}`);
}
