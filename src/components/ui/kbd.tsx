import { clsx } from "clsx";
import type { ReactNode } from "react";

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={clsx(
        "inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[3px] border border-rule-strong border-b-2 bg-surface px-1 font-mono text-[10.5px] leading-none text-ink-2",
        className,
      )}
    >
      {children}
    </kbd>
  );
}
