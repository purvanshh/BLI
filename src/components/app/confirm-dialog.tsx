"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

/** Native <dialog>: focus trapping, Esc and backdrop come for free. */
export function ConfirmDialog({
  open,
  title,
  body,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
      className="m-auto w-[min(420px,calc(100vw-32px))] rounded-md border border-rule-strong bg-surface p-0 text-ink shadow-[0_20px_50px_-20px_rgba(27,26,23,0.45)] backdrop:bg-ink/30 open:animate-rise"
    >
      <div className="px-5 pt-5 pb-4">
        <h2 className="font-serif text-[18px] font-semibold">{title}</h2>
        <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-2">{body}</p>
      </div>
      <div className="flex justify-end gap-2 border-t border-rule bg-surface-sunk/50 px-5 py-3">
        <Button size="sm" variant="secondary" onClick={onCancel} autoFocus>
          Cancel
        </Button>
        <Button size="sm" variant="primary" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
