"use client";

import { useSyncExternalStore } from "react";

const subscribe = (tick: () => void) => {
  const id = setInterval(tick, 15_000);
  return () => clearInterval(id);
};
const nowMinute = () => Math.floor(Date.now() / 60_000);

/** Current time in whole minutes (ms), or null during server rendering and hydration. */
export function useNowMinute(): number | null {
  const minute = useSyncExternalStore(subscribe, nowMinute, () => null);
  return minute === null ? null : minute * 60_000;
}
