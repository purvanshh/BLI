"use client";

import * as PopoverPrimitive from "@radix-ui/react-popover";
import { clsx } from "clsx";
import type { ComponentPropsWithoutRef } from "react";

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;

export function PopoverContent({
  className,
  align = "start",
  sideOffset = 6,
  ...props
}: ComponentPropsWithoutRef<typeof PopoverPrimitive.Content>) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        align={align}
        sideOffset={sideOffset}
        collisionPadding={12}
        className={clsx(
          "z-50 rounded-md border border-rule-strong bg-surface p-0 text-ink shadow-[0_10px_30px_-12px_rgba(27,26,23,0.28),0_2px_6px_-2px_rgba(27,26,23,0.08)] outline-none animate-rise",
          className,
        )}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}
