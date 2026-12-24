"use client";

import { TZ } from "@/lib/format";
import { useNowMinute } from "@/lib/use-now";

const fmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TZ,
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** Current date and time in Pakistan (PKT), from the visitor's clock. */
export function PktClock({ className }: { className?: string }) {
  const now = useNowMinute();
  if (now === null) return <span className={className} aria-hidden />;
  return (
    <time className={className} dateTime={new Date(now).toISOString()}>
      {fmt.format(new Date(now)).replace(",", "")} PKT
    </time>
  );
}
