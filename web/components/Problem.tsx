"use client";
import type { ReactNode } from "react";
import { Unsure } from "notyeti";
import { explorer } from "../lib/here.ts";
import { Refusal } from "../lib/send.ts";

/** What went wrong, in the contract's own words when it was the contract. */
export function Problem({ error }: { error: Error | null | undefined }) {
  if (!error) return null;
  const digest = error instanceof Refusal ? error.digest : null;
  return (
    <p className="problem" role="alert">
      {error.message.replace(/\.?$/, ".")}
      {digest && <> <Proof digest={digest}>The refusal on Sui</Proof></>}
      {error instanceof Unsure && <> <Proof digest={error.digest}>Look it up</Proof></>}
    </p>
  );
}

export const Proof = ({ digest, children }: { digest: string; children: ReactNode }) =>
  <a className="proof" href={explorer("tx", digest)} target="_blank" rel="noreferrer">{children}</a>;
