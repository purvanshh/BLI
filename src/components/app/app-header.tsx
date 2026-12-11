"use client";

import { clsx } from "clsx";
import { ArrowLeft, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";

export function AppHeader({
  mode,
  model,
  view,
  onEdit,
  onNew,
}: {
  mode: "live" | "demo" | null;
  model: string | null;
  view: "input" | "running" | "results";
  onEdit: () => void;
  onNew: () => void;
}) {
  return (
    <header className="no-print sticky top-0 z-30 border-b border-rule bg-surface">
      <div className="relative mx-auto flex h-14 max-w-[1680px] items-center gap-4 px-4 sm:px-6">
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <div className="flex items-center gap-2.5">
          <span
            aria-hidden
            className="flex size-7 items-center justify-center rounded-[5px] bg-ink font-serif text-[17px] font-semibold leading-none text-white"
          >
            §
          </span>
          <span className="whitespace-nowrap font-serif text-[16px] font-semibold tracking-[-0.005em] text-ink sm:text-[17px]">Contradiction Review</span>
        </div>

        {mode ? (
          <span
            className={clsx(
              "hidden items-center gap-1.5 rounded-full border px-2.5 py-[3px] text-[13px] font-medium sm:inline-flex",
              mode === "demo" ? "border-inferential-rule bg-inferential-soft text-inferential" : "border-rule bg-surface-sunk text-ink-2",
            )}
            title={mode === "demo" ? "No API key configured: the sample runs on a recorded model response." : `Live analysis with ${model}`}
          >
            <span aria-hidden className={clsx("size-1.5 rounded-full", mode === "demo" ? "bg-inferential" : "bg-ok")} />
            {mode === "demo" ? "Demo mode" : <>Live · <span className="font-mono text-[13px]">{model}</span></>}
          </span>
        ) : null}

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          {view === "results" ? (
            <>
              <Button size="sm" variant="ghost" onClick={onEdit}>
                <ArrowLeft aria-hidden className="size-3.5" />
                <span className="hidden sm:inline">Edit transcripts</span>
                <span className="sm:hidden">Edit</span>
              </Button>
              <Button size="sm" variant="secondary" onClick={onNew}>
                <Plus aria-hidden className="size-3.5" />
                <span className="hidden sm:inline">Start a new comparison</span>
                <span className="sm:hidden">New</span>
              </Button>
            </>
          ) : null}
        </div>
      </div>
    </header>
  );
}
