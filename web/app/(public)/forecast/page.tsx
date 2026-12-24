import type { Metadata } from "next";
import { Suspense } from "react";

import { ForecastCards } from "@/components/forecast-cards";
import { ApiError, PageHeader, SourceNote } from "@/components/section";
import { CardsSkeleton } from "@/components/skeletons";
import { getLatest } from "@/lib/api";
import { fmtDayHour } from "@/lib/format";

export const metadata: Metadata = { title: "Next 24 Hours" };

export default function ForecastPage() {
  return (
    <>
      <PageHeader
        title="Next 24 hours"
        description="Hour-by-hour forecasts from the best model for each metric. The shaded band is where the value should land 8 times out of 10 (P10 to P90). Times in PKT."
      />
      <Suspense fallback={<CardsSkeleton />}>
        <Forecast />
      </Suspense>
    </>
  );
}

async function Forecast() {
  const res = await getLatest();
  if (!res.ok) return <ApiError what="the forecast" error={res.error} />;
  const { meta, data: snap } = res.data;
  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">Issued {fmtDayHour(snap.issued_at)} by the Forecast Agent.</p>
      <ForecastCards snap={snap} />
      <SourceNote meta={meta} />
    </div>
  );
}
