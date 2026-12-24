"use client";

// One shared poll of /api/pipeline for every component on the page (top bar, pipeline page).
// Polls every 60 s while the tab is visible; the server caches GitHub for a minute anyway.
import { useSyncExternalStore } from "react";

import type { PipelineStatus } from "./github";
import type { Result } from "./types";

const POLL_MS = 60_000;
let current: Result<PipelineStatus> | null = null;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;

async function load() {
  if (document.visibilityState !== "visible") return;
  try {
    const res = await fetch("/api/pipeline", { cache: "no-store" });
    current = (await res.json()) as Result<PipelineStatus>;
  } catch (error) {
    current = { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  if (!timer) {
    void load();
    timer = setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", load);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && timer) {
      clearInterval(timer);
      timer = null;
      document.removeEventListener("visibilitychange", load);
    }
  };
}

/** Pipeline status from GitHub Actions, or null until the first answer arrives. */
export const usePipelineStatus = () => useSyncExternalStore(subscribe, () => current, () => null);
