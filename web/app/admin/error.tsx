"use client";

import { RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto max-w-lg space-y-4 rounded-xl border bg-card p-6 text-center">
      <h1 className="text-lg font-semibold">Something went wrong on this page</h1>
      <p className="text-sm text-muted-foreground">
        The forecast API may be waking up (the free server sleeps when idle). Try again in a moment.
        {error.digest ? ` (ref ${error.digest})` : null}
      </p>
      <Button onClick={reset}>
        <RefreshCw aria-hidden /> Try again
      </Button>
    </div>
  );
}
