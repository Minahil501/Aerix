"use client";

import { useSyncExternalStore } from "react";

import { fmtDayHour, toDate } from "@/lib/format";

const subscribe = (tick: () => void) => {
  const id = setInterval(tick, 30_000);
  return () => clearInterval(id);
};
// Minute resolution keeps the snapshot stable between renders.
const nowMinute = () => Math.floor(Date.now() / 60_000);

function relative(iso: string, minute: number): string {
  // Both sides are whole minutes, so a time a few seconds old never reads "in 1 min".
  const mins = minute - Math.floor(toDate(iso).getTime() / 60_000);
  const future = mins < 0;
  const m = Math.abs(mins);
  const text = m < 1 ? "just now" : m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`;
  if (text === "just now") return text;
  return future ? `in ${text}` : `${text} ago`;
}

/** "12 min ago", with the exact PKT time on hover. Shows the PKT time until the browser takes over. */
export function TimeAgo({ iso, className }: { iso: string; className?: string }) {
  const minute = useSyncExternalStore(subscribe, nowMinute, () => null);
  return (
    <time dateTime={toDate(iso).toISOString()} title={fmtDayHour(iso)} className={className}>
      {minute === null ? fmtDayHour(iso) : relative(iso, minute)}
    </time>
  );
}
