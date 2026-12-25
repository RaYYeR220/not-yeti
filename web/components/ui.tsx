"use client";
import { type ReactNode, useEffect, useRef } from "react";
import { explorer } from "../lib/deployment.ts";
import { Refusal } from "../lib/send.ts";

/** What went wrong, in the contract's own words when it was the contract. */
export function Problem({ error }: { error: Error | null | undefined }) {
  if (!error) return null;
  const digest = error instanceof Refusal ? error.digest : null;
  return (
    <p className="problem" role="alert">
      {error.message.replace(/\.?$/, ".")}
      {digest && <> <Proof digest={digest}>The refusal on Sui</Proof></>}
    </p>
  );
}

export const Proof = ({ digest, children }: { digest: string; children: ReactNode }) =>
  <a className="proof" href={explorer("tx", digest)} target="_blank" rel="noreferrer">{children}</a>;

export function Button({ busy, primary, children, ...rest }: React.ComponentProps<"button"> & { busy?: boolean; primary?: boolean }) {
  return (
    <button type="button" {...rest} className={`button ${primary ? "primary" : ""} ${rest.className ?? ""}`} disabled={rest.disabled || busy} aria-busy={busy}>
      {children}
    </button>
  );
}

/** A window over the page. Escape and a click outside close it. */
export function Sheet({ title, onClose, wide, children }: { title: string; onClose(): void; wide?: boolean; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = dialog.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={dialog} className={`sheet ${wide ? "wide" : ""}`} aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onMouseDown={(e) => { if (e.target === dialog.current) onClose(); }}
    >
      <div className="sheet-body">
        <header><h2>{title}</h2><button type="button" className="quiet" onClick={onClose}>Close</button></header>
        {children}
      </div>
    </dialog>
  );
}
