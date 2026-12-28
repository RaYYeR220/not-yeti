"use client";
import { type ReactNode, useEffect, useRef } from "react";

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
