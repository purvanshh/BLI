"use client";

import dynamic from "next/dynamic";

/**
 * The workspace reads saved drafts and results from localStorage on first
 * render, so it only renders in the browser. The skeleton matches the
 * header height to avoid layout shift.
 */
const Workspace = dynamic(() => import("./workspace").then((m) => m.Workspace), {
  ssr: false,
  loading: () => (
    <div className="flex min-h-dvh flex-col" aria-busy="true">
      <div className="h-14 border-b border-rule bg-surface" />
      <div className="mx-auto w-full max-w-[1280px] px-4 pt-10 sm:px-6">
        <div className="h-8 w-80 max-w-full animate-pulse rounded bg-surface-sunk" />
        <div className="mt-3 h-4 w-[520px] max-w-full animate-pulse rounded bg-surface-sunk" />
        <div className="mt-8 grid gap-4 lg:grid-cols-2">
          <div className="h-[480px] animate-pulse rounded-md border border-rule bg-surface" />
          <div className="h-[480px] animate-pulse rounded-md border border-rule bg-surface" />
        </div>
      </div>
    </div>
  ),
});

export function ClientRoot() {
  return <Workspace />;
}
