"use client";

import { CheckCircle2 } from "lucide-react";

export function Toast({ message }: { message: string | null }) {
  return (
    <div aria-live="polite" className="no-print pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4">
      {message ? (
        <div
          key={message}
          className="pointer-events-auto flex items-center gap-2 rounded-md bg-ink px-3.5 py-2.5 text-[13px] text-white shadow-lg animate-rise"
        >
          <CheckCircle2 aria-hidden className="size-4 text-[#9fd3b0]" />
          {message}
        </div>
      ) : null}
    </div>
  );
}
